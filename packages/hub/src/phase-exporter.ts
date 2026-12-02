import { constants } from "node:fs";
import { open, realpath, stat, type FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PhaseRecorder, PHASE_LIMITS, PhaseRecordSchema, diagnostic, type PhaseRecord } from "./phase-recorder.js";

const WARNING = "hub phase diagnostics unavailable\n";

/** Closed validation is repeated at the export boundary; never truncate a JSON record. */
export function encodePhaseRecord(record: PhaseRecord): string | undefined {
  const line = JSON.stringify(PhaseRecordSchema.parse(record)) + "\n";
  return Buffer.byteLength(line) <= PHASE_LIMITS.recordBytes ? line : undefined;
}

/** Owned lane. Sink injection is confined to this deferred exporter, never domain code. */
export class PhaseExporter {
  private timer: ReturnType<typeof setInterval> | undefined;
  private writing = false;
  private closed = false;
  private stopping = false;
  private finalized = false;
  private warned = false;
  private bytes = 0;
  private lastAnchor = 0;
  constructor(
    readonly recorder: PhaseRecorder,
    private readonly write: (batch: string) => Promise<void>,
    private readonly close: () => Promise<void>,
    private readonly warn: () => void = () => { process.stderr.write(WARNING); },
  ) {}
  get outstanding(): boolean { return this.writing; }
  get reservedBytes(): number { return this.bytes; }
  private warning(): void {
    if (this.warned) return;
    this.warned = true;
    try { this.warn(); } catch { /* no logging fallback */ }
  }
  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    try { void this.close().catch(() => this.warning()); } catch { this.warning(); }
  }
  private fail(): void {
    this.warning();
    diagnostic(this.recorder, r => r.exportFailed());
    this.finish();
  }
  private encode(records: PhaseRecord[]): string {
    let batch = "";
    for (const record of records) {
      const line = encodePhaseRecord(record);
      if (line === undefined) this.recorder.count("oversize");
      else batch += line;
    }
    return batch;
  }
  private submit(batch: string, complete: () => void): void {
    if (this.closed || this.writing) return;
    this.writing = true;
    this.bytes += Buffer.byteLength(batch);
    const records = batch.split("\n").length - 1;
    try {
      void this.write(batch).then(() => {
        this.writing = false;
        if (this.closed) return;
        try { complete(); } catch { diagnostic(this.recorder, r => r.fault()); this.warning(); this.finalize(); }
      }, () => { this.writing = false; diagnostic(this.recorder, r => r.count("export", records)); this.fail(); });
    } catch { this.writing = false; diagnostic(this.recorder, r => r.count("export", records)); this.fail(); }
  }
  start(build: string): void {
    if (this.stopping || this.closed) { this.finish(); return; }
    try {
      const header = this.encode([this.recorder.header(build)]);
      if (!header) throw new Error("diagnostic header unavailable");
      this.submit(header, () => {
        if (this.stopping) { this.finalize(); return; }
        this.recorder.activate();
        this.timer = setInterval(() => this.drain(), 1000);
        this.timer.unref();
      });
    } catch { diagnostic(this.recorder, r => r.fault()); this.fail(); }
  }
  drain(): void {
    if (this.closed || this.writing || this.finalized) return;
    let unsubmitted = 0;
    let oversizeBefore = 0;
    const discard = () => {
      const count = Math.max(0, unsubmitted - (this.recorder.snapshotCounters().oversize - oversizeBefore));
      unsubmitted = 0;
      this.recorder.count("budget", count);
    };
    try {
      if (this.stopping || this.recorder.reason) { this.finalize(); return; }
      const now = this.recorder.time();
      const anchorDue = now - this.lastAnchor >= 60_000_000;
      oversizeBefore = this.recorder.snapshotCounters().oversize;
      const records = this.recorder.take(anchorDue ? 62 : 63);
      unsubmitted = records.length;
      if (this.recorder.reason) { discard(); this.finalize(); return; }
      records.push(...this.recorder.metadata(anchorDue));
      unsubmitted = records.length;
      if (anchorDue) this.lastAnchor = now;
      const batch = this.encode(records);
      if (Buffer.byteLength(batch) > PHASE_LIMITS.batchBytes) throw new Error("diagnostic batch limit");
      if (this.bytes + Buffer.byteLength(batch) > PHASE_LIMITS.bytes - PHASE_LIMITS.reserve) {
        discard();
        this.recorder.stop("bytes");
        this.finalize();
        return;
      }
      this.submit(batch, () => { if (this.stopping || this.recorder.reason) this.finalize(); });
      unsubmitted = 0;
    } catch {
      diagnostic(this.recorder, () => discard());
      diagnostic(this.recorder, r => r.fault());
      this.warning();
      this.finalize();
    }
  }
  stop(): void {
    if (this.closed || this.stopping) return;
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    diagnostic(this.recorder, r => r.stop("shutdown"));
    // Export scheduling is never inside server.close or a transport callback.
    setImmediate(() => this.finalize()).unref();
  }
  private finalize(): void {
    if (this.closed || this.writing || this.finalized) return;
    this.finalized = true;
    try {
      const batch = this.encode([this.recorder.summary()]);
      if (this.bytes + Buffer.byteLength(batch) > PHASE_LIMITS.bytes) { this.finish(); return; }
      this.submit(batch, () => this.finish());
    } catch { this.warning(); this.finish(); }
  }
}

function contained(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

async function privateOutput(path: string, database: string): Promise<FileHandle> {
  if (!isAbsolute(path) || path.length > 4096) throw new Error("invalid diagnostic destination");
  const parent = dirname(path);
  const actualParent = await realpath(parent);
  if (actualParent !== resolve(parent)) throw new Error("indirect diagnostic destination");
  const info = await stat(parent);
  if (!info.isDirectory() || (info.mode & 0o077) !== 0 || (process.getuid && info.uid !== process.getuid())) throw new Error("nonprivate diagnostic directory");
  const db = resolve(database);
  if ([db, db + "-wal", db + "-shm", db + "-journal"].includes(resolve(path))) throw new Error("database destination");
  // Reject installed package content and any enclosing source checkout.
  let source = dirname(fileURLToPath(import.meta.url));
  while (true) {
    if (contained(source, path)) throw new Error("source destination");
    const parentSource = dirname(source);
    if (parentSource === source) break;
    try { await stat(resolve(parentSource, ".git")); source = parentSource; }
    catch {
      // src/dist -> hub -> packages -> repository; stop at the source/package boundary.
      if (["src", "dist", "hub", "packages"].includes(source.split(sep).at(-1) ?? "")) source = parentSource;
      else break;
    }
  }
  return open(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
}

/** Startup is fire-and-forget; stop during open never starts a header or capture. */
export function startPhaseDiagnostics(env: NodeJS.ProcessEnv, database: string, build: string): { recorder: PhaseRecorder; stop: () => void } | undefined {
  if (env.KOM_HUB_PHASE_DIAGNOSTICS !== "1") return undefined;
  let stopped = false;
  let exporter: PhaseExporter | undefined;
  let recorder: PhaseRecorder;
  try { recorder = new PhaseRecorder(false); }
  catch { try { process.stderr.write(WARNING); } catch { /* no fallback */ } return undefined; }
  const path = env.KOM_HUB_PHASE_DIAGNOSTICS_FILE;
  const warn = () => { try { process.stderr.write(WARNING); } catch { /* no fallback */ } };
  void (async () => {
    let handle: FileHandle | undefined;
    try {
      if (!path) throw new Error("missing destination");
      handle = await privateOutput(path, database);
      const owned = handle;
      if (stopped) { await owned.close(); return; }
      exporter = new PhaseExporter(recorder, async batch => { await owned.writeFile(batch, "utf8"); }, async () => { await owned.close(); }, warn);
      exporter.start(build);
    } catch {
      warn();
      diagnostic(recorder, r => r.exportFailed());
      if (handle) { try { await handle.close(); } catch { /* no fallback */ } }
    }
  })();
  return { recorder, stop: () => { stopped = true; diagnostic(recorder, r => r.stop("shutdown")); exporter?.stop(); } };
}
