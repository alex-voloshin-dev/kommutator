import { fork } from "node:child_process";
import { mkdtemp, readFile, rm, stat, symlink, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { dispatch } from "../src/rpc.js";
import { PhaseExporter, startPhaseDiagnostics } from "../src/phase-exporter.js";
import { PhaseRecorder, PHASE_LIMITS, PhaseRecordSchema, type PhaseRecord } from "../src/phase-recorder.js";
const directories: string[] = [];
const stops: (() => void)[] = [];
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
afterEach(async () => { for (const stop of stops.splice(0)) stop(); vi.restoreAllMocks(); for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true }); });
async function directory() { const dir = await mkdtemp(join(tmpdir(), "kom-phase-")); directories.push(dir); return dir; }
async function until(check: () => boolean) {
  const deadline = Date.now() + 2000;
  while (!check()) { if (Date.now() > deadline) throw new Error("diagnostic wait expired"); await new Promise(resolve => setTimeout(resolve, 5)); }
}

it("disabled startup does not allocate or read a clock", () => {
  const clock = vi.spyOn(process.hrtime, "bigint");
  expect(startPhaseDiagnostics({}, ":memory:", "0.19.2")).toBeUndefined();
  expect(clock).not.toHaveBeenCalled();
});

it("creates a private exclusive file with a closed header and bounded finalization", async () => {
  const path = join(await directory(), "capture.jsonl");
  const d = startPhaseDiagnostics({ KOM_HUB_PHASE_DIAGNOSTICS: "1", KOM_HUB_PHASE_DIAGNOSTICS_FILE: path }, ":memory:", "0.19.2")!;
  stops.push(d.stop);
  await until(() => d.recorder.token() !== undefined);
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  d.stop();
  await until(() => d.recorder.reason === "shutdown");
  await new Promise(resolve => setTimeout(resolve, 30));
  const records = (await readFile(path, "utf8")).trim().split("\n").map(line => PhaseRecordSchema.parse(JSON.parse(line)));
  expect(records[0]?.kind).toBe("header");
  expect(records.at(-1)?.kind).toBe("summary");
});

it.each(["existing", "symlink", "public-directory", "database", "missing", "source"])("rejects %s output and emits only a static warning", async kind => {
  const dir = await directory();
  let path = join(dir, "capture-canary");
  let db = ":memory:";
  if (kind === "existing") await writeFile(path, "retained");
  if (kind === "symlink") { await writeFile(join(dir, "target"), "retained"); await symlink(join(dir, "target"), path); }
  if (kind === "public-directory") await chmod(dir, 0o755);
  if (kind === "database") db = path;
  if (kind === "missing") path = join(dir, "nonexistent", "capture-canary");
  if (kind === "source") path = join(process.cwd(), "capture-canary");
  const warnings: string[] = [];
  vi.spyOn(process.stderr, "write").mockImplementation(chunk => { warnings.push(String(chunk)); return true; });
  const d = startPhaseDiagnostics({ KOM_HUB_PHASE_DIAGNOSTICS: "1", KOM_HUB_PHASE_DIAGNOSTICS_FILE: path }, db, "0.19.2")!;
  stops.push(d.stop);
  await until(() => warnings.length > 0);
  expect(warnings).toEqual(["hub phase diagnostics unavailable\n"]);
  expect(d.recorder.token()).toBeUndefined();
  expect(dispatch('{"id":1,"method":"status"}', () => 7, undefined, d.recorder)).toContain('"result":7');
  if (kind === "existing" || kind === "symlink") expect(await readFile(path, "utf8")).toBe("retained");
});

it("accounts for all written bytes including header, outstanding batch and one summary", async () => {
  const r = new PhaseRecorder(false);
  let bytes = 0;
  const writes: number[] = [];
  let summaries = 0;
  const exporter = new PhaseExporter(r, async batch => {
    const size = Buffer.byteLength(batch); bytes += size; writes.push(size);
    for (const line of batch.trim().split("\n")) if (PhaseRecordSchema.parse(JSON.parse(line)).kind === "summary") summaries++;
  }, async () => {});
  exporter.start("0.19.2"); await tick();
  const token = r.token();
  for (let batch = 0; batch < 1000 && !r.reason; batch++) {
    for (let n = 0; n < 63; n++) r.record(token, 0, "dispatch", "enter");
    exporter.drain(); await tick();
    expect(exporter.reservedBytes).toBe(bytes);
  }
  expect(r.reason).toBe("bytes");
  await tick();
  expect(summaries).toBe(1);
  expect(bytes).toBeLessThanOrEqual(PHASE_LIMITS.bytes);
  expect(bytes).toBeGreaterThan(PHASE_LIMITS.bytes - PHASE_LIMITS.reserve - PHASE_LIMITS.batchBytes);
  expect(Math.max(...writes)).toBeLessThanOrEqual(PHASE_LIMITS.batchBytes);
  expect(r.snapshotCounters().budget).toBeGreaterThan(0);
  exporter.stop();
});

it.each(["startup", "ordinary", "delayed-startup", "delayed-ordinary"])("separates domain close from natural child exit: %s", async mode => {
  const path = join(await directory(), "capture.jsonl");
  const started = performance.now();
  const events: { event: string; elapsed: number }[] = [];
  const child = fork(new URL("./fixtures/phase-lifecycle.mjs", import.meta.url), [mode, path], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let stderr = "";
  child.stderr?.on("data", chunk => { stderr += String(chunk).slice(0, 2048); });
  const watchdog = setTimeout(() => child.kill("SIGKILL"), 4000);
  child.on("message", message => {
    if (typeof message === "object" && message && "event" in message && "elapsed" in message && typeof message.event === "string" && typeof message.elapsed === "number") events.push({ event: message.event, elapsed: message.elapsed });
  });
  const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
  clearTimeout(watchdog);
  expect(exit, stderr).toEqual({ code: 0, signal: null });
  const close = events.find(event => event.event === "domain-close");
  expect(close).toBeDefined();
  expect(performance.now() - started).toBeLessThan(4000);
  if (mode.startsWith("delayed")) {
    const diagnosticClose = events.find(event => event.event === "diagnostic-close");
    expect(diagnosticClose).toBeDefined();
    expect(diagnosticClose!.elapsed - close!.elapsed).toBeGreaterThan(50);
  }
});

it("loses unflushed phase markers when a stalled disposable child is killed", async () => {
  const path = join(await directory(), "capture.jsonl");
  const child = fork(new URL("./fixtures/phase-lifecycle.mjs", import.meta.url), ["crash", path], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const watchdog = setTimeout(() => child.kill("SIGKILL"), 4000);
  let observedStall = false;
  child.on("message", message => {
    if (typeof message === "object" && message && "event" in message && message.event === "stall-entered") { observedStall = true; child.kill("SIGKILL"); }
  });
  const signal = await new Promise<NodeJS.Signals | null>(resolve => child.once("exit", (_code, signal) => resolve(signal)));
  clearTimeout(watchdog);
  expect(observedStall).toBe(true);
  expect(signal).toBe("SIGKILL");
  const records = (await readFile(path, "utf8")).trim().split("\n").map(line => PhaseRecordSchema.parse(JSON.parse(line)));
  expect(records.map(record => record.kind)).toEqual(["header"]);
});
