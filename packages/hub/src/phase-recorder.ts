import { randomBytes } from "node:crypto";
import * as z from "zod";
import type { MethodName } from "@kommutator/protocol";

export const PHASE_METHODS = ["unknown", "hello", "session.upsert", "session.shared.upsert", "session.heartbeat", "session.gone", "session.list", "message.send", "watch.poll", "inbox.list", "message.read", "receipt.mark", "deliveries.resync.page", "deliveries.resync", "topic.join", "topic.leave", "topic.list", "board.keys", "board.get", "board.put", "board.history", "status"] as const satisfies readonly (MethodName | "unknown")[];
export const PHASES = ["dispatch", "decode", "invoke", "encode", "tx", "begin", "body", "commit", "rollback", "reply-submit"] as const;
const EDGES = ["enter", "exit", "finally"] as const;
const OUTCOMES = ["ok", "throw"] as const;
const TERMINALS = ["reply", "notification", "invalid", "throw"] as const;
const REASONS = ["duration", "bytes", "shutdown", "recorder-fault", "counter-limit"] as const;
export type Phase = typeof PHASES[number];
export type Terminal = typeof TERMINALS[number];
export type StopReason = typeof REASONS[number];
export interface PhaseToken { dispatch: number; method: typeof PHASE_METHODS[number] }
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const common = { v: z.literal(1), capture: z.string().regex(/^[0-9a-f]{32}$/), seq: integer };
const anchor = { wall_ms: integer, mono_before_us: integer, mono_after_us: integer };
const counters = { full: integer, depth: integer, budget: integer, export: integer, oversize: integer, faults: integer };
export const PhaseRecordSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("header"), build: z.string().max(32).regex(/^(?:unknown|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/), pid: integer.min(1), ...anchor }),
  z.strictObject({ ...common, kind: z.literal("phase"), dispatch: integer, tx: integer, mono_us: integer, phase: z.enum(PHASES), edge: z.enum(EDGES), method: z.enum(PHASE_METHODS), outcome: z.enum(OUTCOMES).optional(), terminal: z.enum(TERMINALS).optional() }).refine(r => (r.edge === "exit") === (r.outcome !== undefined) && ((r.phase === "dispatch" && r.edge === "finally") === (r.terminal !== undefined)) && (r.edge !== "finally" || r.phase === "tx" || r.phase === "dispatch")),
  z.strictObject({ ...common, kind: z.literal("anchor"), ...anchor }),
  z.strictObject({ ...common, kind: z.literal("counters"), ...counters }),
  z.strictObject({ ...common, kind: z.literal("summary"), mono_us: integer, reason: z.enum(REASONS), ...counters }),
]);
export type PhaseRecord = z.infer<typeof PhaseRecordSchema>;
export const PHASE_LIMITS = Object.freeze({ slots: 1024, width: 9, depth: 8, records: 64, recordBytes: 512, batchBytes: 32768, bytes: 8 * 1024 * 1024, reserve: 1024, durationUs: 3600 * 1_000_000 });
type Counter = keyof typeof counters;

/** Owned bounded observer. No sink or user callback runs on the observed path. */
export class PhaseRecorder {
  private readonly ring = new Float64Array(PHASE_LIMITS.slots * PHASE_LIMITS.width);
  private readonly stack: (PhaseToken | undefined)[] = [];
  private nesting = 0;
  private head = 0;
  private length = 0;
  private sequence = 0;
  private dispatchOrdinal = 0;
  private txOrdinal = 0;
  private active: boolean;
  private readonly origin = process.hrtime.bigint();
  private readonly capture = randomBytes(16).toString("hex");
  private counts = { full: 0, depth: 0, budget: 0, export: 0, oversize: 0, faults: 0 };
  reason: StopReason | undefined;

  constructor(active = true) { this.active = active; }
  activate(): void { if (!this.reason) this.active = true; }
  get pending(): number { return this.length; }
  get allocationBytes(): number { return this.ring.byteLength; }
  snapshotCounters() { return { ...this.counts }; }
  time(): number {
    const time = Number((process.hrtime.bigint() - this.origin) / 1000n);
    if (!Number.isSafeInteger(time) || time < 0) throw new Error("invalid diagnostic clock");
    return time;
  }
  fault(): void { this.count("faults"); this.stop("recorder-fault"); }
  count(key: Counter, amount = 1): void {
    this.counts[key] = Math.min(Number.MAX_SAFE_INTEGER, this.counts[key] + amount);
    if (this.counts[key] === Number.MAX_SAFE_INTEGER && !this.reason) this.stop("counter-limit");
  }
  stop(reason: StopReason): void {
    this.active = false;
    this.reason ??= reason;
    this.counts.budget = Math.min(Number.MAX_SAFE_INTEGER, this.counts.budget + this.length);
    this.length = 0;
  }
  exportFailed(): void {
    this.count("export", this.length);
    this.length = 0;
    this.active = false;
  }
  private next(): number | undefined {
    if (this.sequence === Number.MAX_SAFE_INTEGER) { this.stop("counter-limit"); return undefined; }
    return this.sequence++;
  }
  private admit(): boolean {
    if (!this.active) return false;
    if (this.time() >= PHASE_LIMITS.durationUs) { this.stop("duration"); return false; }
    return true;
  }
  token(): PhaseToken | undefined {
    if (!this.admit()) return undefined;
    if (this.nesting >= PHASE_LIMITS.depth) { this.count("depth"); return undefined; }
    if (this.dispatchOrdinal === Number.MAX_SAFE_INTEGER) { this.stop("counter-limit"); return undefined; }
    return { dispatch: ++this.dispatchOrdinal, method: "unknown" };
  }
  push(token: PhaseToken | undefined): void {
    if (this.nesting < PHASE_LIMITS.depth) this.stack[this.nesting] = token;
    this.nesting++;
  }
  pop(): void {
    this.nesting = Math.max(0, this.nesting - 1);
    if (this.nesting < PHASE_LIMITS.depth) this.stack.length = this.nesting;
  }
  current(): PhaseToken | undefined { return this.nesting > PHASE_LIMITS.depth ? undefined : this.stack[this.nesting - 1]; }
  method(token: PhaseToken | undefined, method: string): void {
    if (token) token.method = PHASE_METHODS.find(m => m === method) ?? "unknown";
  }
  transaction(): number | undefined {
    if (!this.admit() || (this.nesting > 0 && !this.current())) return undefined;
    if (this.txOrdinal === Number.MAX_SAFE_INTEGER) { this.stop("counter-limit"); return undefined; }
    return ++this.txOrdinal;
  }
  record(token: PhaseToken | undefined, tx: number, phase: Phase, edge: typeof EDGES[number], outcome?: typeof OUTCOMES[number], terminal?: Terminal): void {
    if (!this.admit() || (!token && (tx === 0 || this.nesting > 0))) return;
    const seq = this.next();
    if (seq === undefined) return;
    if (this.length === PHASE_LIMITS.slots) { this.count("full"); return; }
    const offset = ((this.head + this.length) % PHASE_LIMITS.slots) * PHASE_LIMITS.width;
    this.ring.set([seq, token?.dispatch ?? 0, tx, this.time(), PHASES.indexOf(phase), EDGES.indexOf(edge), PHASE_METHODS.indexOf(token?.method ?? "unknown"), outcome === undefined ? -1 : OUTCOMES.indexOf(outcome), terminal === undefined ? -1 : TERMINALS.indexOf(terminal)], offset);
    this.length++;
  }
  private base() {
    const seq = this.next();
    if (seq === undefined) throw new Error("diagnostic sequence exhausted");
    return { v: 1 as const, capture: this.capture, seq };
  }
  anchor() {
    const mono_before_us = this.time();
    const wall_ms = Date.now();
    return { wall_ms, mono_before_us, mono_after_us: this.time() };
  }
  header(build: string): PhaseRecord {
    return { ...this.base(), kind: "header", build: build.length <= 32 && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(build) ? build : "unknown", pid: process.pid, ...this.anchor() };
  }
  metadata(anchorDue = false): PhaseRecord[] {
    return [...(anchorDue ? [{ ...this.base(), kind: "anchor" as const, ...this.anchor() }] : []), { ...this.base(), kind: "counters", ...this.counts }];
  }
  summary(): PhaseRecord { return { ...this.base(), kind: "summary", mono_us: this.time(), reason: this.reason ?? "shutdown", ...this.counts }; }
  /** Only deferred exporter/test harness calls this; at most one bounded batch is materialized. */
  take(limit: number): PhaseRecord[] {
    this.admit();
    const records: PhaseRecord[] = [];
    for (let i = 0, count = Math.min(this.length, Math.max(0, Math.min(limit, 64))); i < count; i++) {
      const o = this.head * PHASE_LIMITS.width;
      const n = (index: number) => this.ring[o + index] ?? 0;
      const outcome = OUTCOMES[n(7)];
      const terminal = TERMINALS[n(8)];
      records.push({ v: 1, capture: this.capture, seq: n(0), kind: "phase", dispatch: n(1), tx: n(2), mono_us: n(3), phase: PHASES[n(4)] ?? "dispatch", edge: EDGES[n(5)] ?? "enter", method: PHASE_METHODS[n(6)] ?? "unknown", ...(outcome === undefined ? {} : { outcome }), ...(terminal === undefined ? {} : { terminal }) });
      this.head = (this.head + 1) % PHASE_LIMITS.slots;
      this.length--;
    }
    return records;
  }
}

/** Guard even method access/finalizers; diagnostic failures never reach domain catch scopes. */
export function diagnostic<T>(recorder: PhaseRecorder | undefined, action: (r: PhaseRecorder) => T): T | undefined {
  if (!recorder) return undefined;
  try { return action(recorder); } catch { try { recorder.fault(); } catch { /* best effort only */ } return undefined; }
}
export function observe<T>(recorder: PhaseRecorder | undefined, token: PhaseToken | undefined, tx: number, phase: Phase, action: () => T): T {
  diagnostic(recorder, r => r.record(token, tx, phase, "enter"));
  try {
    const result = action();
    diagnostic(recorder, r => r.record(token, tx, phase, "exit", "ok"));
    return result;
  } catch (error) {
    diagnostic(recorder, r => r.record(token, tx, phase, "exit", "throw"));
    throw error;
  }
}
