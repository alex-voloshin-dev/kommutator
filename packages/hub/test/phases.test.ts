import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhaseRecorder, PHASE_LIMITS, PhaseRecordSchema, diagnostic, type PhaseRecord } from "../src/phase-recorder.js";
import { PhaseExporter, encodePhaseRecord } from "../src/phase-exporter.js";
import { createHubRuntime, dispatch } from "../src/rpc.js";
import { transaction } from "../src/context.js";

const request = JSON.stringify({ id: "private-request-canary", method: "status", params: { secret: "private-payload-canary" } });
const phases = (r: PhaseRecorder) => r.take(64).filter((p): p is Extract<PhaseRecord, { kind: "phase" }> => p.kind === "phase");
const tick = async () => { await Promise.resolve(); await Promise.resolve(); };
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("bounded phase recorder", () => {
  it("keeps fixed allocation, drops new records and leaves sequence gaps", () => {
    const r = new PhaseRecorder();
    const token = r.token();
    for (let i = 0; i < 1050; i++) r.record(token, 0, "dispatch", "enter");
    expect(r.allocationBytes).toBeLessThanOrEqual(128 * 1024);
    expect(r.pending).toBe(1024);
    expect(r.snapshotCounters().full).toBe(26);
    expect(phases(r)[0]?.seq).toBe(0);
    r.record(token, 0, "dispatch", "enter");
    const all: PhaseRecord[] = [];
    while (r.pending) all.push(...r.take(64));
    expect(all.at(-1)?.seq).toBe(1050);
    expect(all.some(p => p.seq === 1024)).toBe(false);
  });

  it("restores reentrant scopes and suppresses depth-eight descendants and their transactions", () => {
    const r = new PhaseRecorder();
    const tokens: number[] = [];
    const recur = (depth: number): unknown => dispatch(request, () => {
      const current = r.current();
      if (current) tokens.push(current.dispatch);
      if (depth < 10) recur(depth + 1);
      expect(r.current()).toBe(current);
      if (depth >= 8) expect(r.transaction()).toBeUndefined();
      return true;
    }, undefined, r);
    recur(0);
    expect(tokens).toHaveLength(8);
    expect(new Set(tokens).size).toBe(8);
    expect(r.snapshotCounters().depth).toBe(3);
    expect(r.current()).toBeUndefined();
    expect(r.transaction()).toBe(1);
  });

  it("expires at admission even without a timer tick, and saturates counters", () => {
    const r = new PhaseRecorder();
    const token = r.token();
    r.record(token, 0, "dispatch", "enter");
    vi.spyOn(r, "time").mockReturnValue(PHASE_LIMITS.durationUs);
    r.record(token, 0, "dispatch", "exit", "ok");
    expect(r.reason).toBe("duration");
    expect(r.pending).toBe(0);
    expect(r.snapshotCounters().budget).toBe(1);
    r.count("full", Number.MAX_SAFE_INTEGER);
    r.count("full");
    expect(r.snapshotCounters().full).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("exports only closed records, with all maximum-width variants inside 512 bytes", () => {
    const r = new PhaseRecorder();
    const max = Number.MAX_SAFE_INTEGER;
    const base = { v: 1 as const, capture: "f".repeat(32), seq: max };
    const counts = { full: max, depth: max, budget: max, export: max, oversize: max, faults: max };
    const records: PhaseRecord[] = [
      { ...base, kind: "header", build: "999999999.999999999.999999999", pid: max, wall_ms: max, mono_before_us: max, mono_after_us: max },
      { ...base, kind: "phase", dispatch: max, tx: max, mono_us: max, phase: "reply-submit", edge: "exit", method: "deliveries.resync.page", outcome: "throw" },
      { ...base, kind: "phase", dispatch: max, tx: max, mono_us: max, phase: "dispatch", edge: "finally", method: "deliveries.resync.page", terminal: "notification" },
      { ...base, kind: "anchor", wall_ms: max, mono_before_us: max, mono_after_us: max },
      { ...base, kind: "counters", ...counts },
      { ...base, kind: "summary", mono_us: max, reason: "counter-limit", ...counts },
    ];
    for (const record of records) {
      expect(encodePhaseRecord(record)).toBeDefined();
      expect(Buffer.byteLength(encodePhaseRecord(record)!)).toBeLessThanOrEqual(512);
      expect(PhaseRecordSchema.safeParse({ ...record, secret: "private-canary" }).success).toBe(false);
    }
    expect(r.header("private-path-canary")).toMatchObject({ build: "unknown" });
  });
});

describe("phase failure isolation and transaction boundaries", () => {
  it.each(["record", "time", "push", "pop", "token", "method", "transaction"] as const)("contains a throwing %s without reporting a domain error", method => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec("CREATE TABLE data (value TEXT)");
      const r = new PhaseRecorder();
      const report = vi.fn();
      vi.spyOn(r, method).mockImplementation(() => { throw new Error("private-diagnostic-canary"); });
      const ctx = createHubRuntime({ db, phases: r, onError: report }).context;
      const invoke = () => transaction(ctx, () => { db.exec("INSERT INTO data VALUES ('committed')"); return 7; });
      expect(dispatch(request, invoke, report, r)).toBe(JSON.stringify({ jsonrpc: "2.0", id: "private-request-canary", result: 7 }));
      expect(db.prepare("SELECT * FROM data").all()).toEqual([{ value: "committed" }]);
      expect(report).not.toHaveBeenCalled();
    } finally { db.close(); }
  });

  it.each(["begin", "body", "commit", "rollback", "ok"] as const)("retains failures and observes exact transaction order for %s", failure => {
    const db = new DatabaseSync(":memory:");
    const r = new PhaseRecorder();
    const primary = new Error("private-sql-canary");
    const cleanup = new Error("private-rollback-canary");
    const ctx = createHubRuntime({ db, phases: r }).context;
    const exec = db.exec.bind(db);
    vi.spyOn(db, "exec").mockImplementation(sql => {
      if ((failure === "begin" && sql === "BEGIN IMMEDIATE") || (failure === "commit" && sql === "COMMIT")) throw primary;
      exec(sql);
      if (failure === "rollback" && sql === "ROLLBACK") throw cleanup;
    });
    try {
      let caught: unknown;
      try { transaction(ctx, () => { if (failure === "body" || failure === "rollback") throw primary; return 3; }); }
      catch (error) { caught = error; }
      const observed = phases(r);
      expect(observed.map(p => `${p.phase}:${p.edge}${p.outcome ? ':' + p.outcome : ''}`)).toEqual([
        "tx:enter", "begin:enter", `begin:exit:${failure === "begin" ? "throw" : "ok"}`,
        ...(failure === "begin" ? [] : ["body:enter", `body:exit:${["body", "rollback"].includes(failure) ? "throw" : "ok"}`]),
        ...(["ok", "commit"].includes(failure) ? ["commit:enter", `commit:exit:${failure === "commit" ? "throw" : "ok"}`] : []),
        ...(["body", "rollback", "commit"].includes(failure) ? ["rollback:enter", `rollback:exit:${failure === "rollback" ? "throw" : "ok"}`] : []),
        "tx:finally",
      ]);
      if (failure === "rollback") {
        expect(caught).toBeInstanceOf(AggregateError);
        expect((caught as AggregateError).errors).toEqual([primary, cleanup]);
        expect((caught as AggregateError).cause).toBe(primary);
      } else expect(caught).toBe(failure === "ok" ? undefined : primary);
      expect(observed.every(p => p.dispatch === 0 && p.tx === 1)).toBe(true);
      expect(JSON.stringify(observed)).not.toContain("canary");
    } finally { vi.restoreAllMocks(); db.close(); }
  });

  it("distinguishes invoke success, encode failure and error response encoding", () => {
    const r = new PhaseRecorder();
    const report = vi.fn();
    const circular: { self?: unknown } = {}; circular.self = circular;
    const baseline = dispatch(request, () => circular, () => {});
    expect(dispatch(request, () => circular, report, r)).toBe(baseline);
    expect(phases(r).map(p => [p.phase, p.edge, p.outcome, p.terminal])).toEqual([
      ["dispatch", "enter", undefined, undefined], ["decode", "enter", undefined, undefined], ["decode", "exit", "ok", undefined],
      ["invoke", "enter", undefined, undefined], ["invoke", "exit", "ok", undefined],
      ["encode", "enter", undefined, undefined], ["encode", "exit", "throw", undefined],
      ["encode", "enter", undefined, undefined], ["encode", "exit", "ok", undefined], ["dispatch", "finally", undefined, "reply"],
    ]);
    expect(report).toHaveBeenCalledOnce();
  });

  it.each([true, false])("preserves throwing error callback identity and finally cleanup, notification=%s", notification => {
    const r = new PhaseRecorder();
    const callbackError = {};
    const raw = JSON.stringify({ ...(notification ? {} : { id: 1 }), method: "status" });
    let caught: unknown;
    try { dispatch(raw, () => { throw new Error("handler"); }, () => { throw callbackError; }, r); } catch (error) { caught = error; }
    expect(caught).toBe(callbackError);
    expect(phases(r).at(-1)).toMatchObject({ phase: "dispatch", edge: "finally", terminal: "throw" });
    expect(r.current()).toBeUndefined();
  });

  it("does not encode normal notifications and removes unknown method/data canaries", () => {
    const r = new PhaseRecorder();
    expect(dispatch(JSON.stringify({ method: "private-method-canary", params: { secret: "private-payload-canary" } }), () => true, undefined, r)).toBeUndefined();
    const records = phases(r);
    expect(records.some(p => p.phase === "encode" || p.phase === "reply-submit")).toBe(false);
    expect(records.at(-1)).toMatchObject({ terminal: "notification", method: "unknown" });
    expect(JSON.stringify(records)).not.toContain("canary");
    for (const record of records) expect(PhaseRecordSchema.safeParse(record).success).toBe(true);
  });
});

describe("deferred single-write exporter", () => {
  it("activates after header, reserves metadata slots and anchors, and bounds stalled writes", async () => {
    vi.useFakeTimers();
    const r = new PhaseRecorder(false);
    const writes: string[] = [];
    let complete: (() => void) | undefined;
    const close = vi.fn(async () => {});
    const exporter = new PhaseExporter(r, batch => { writes.push(batch); return new Promise<void>(resolve => { complete = resolve; }); }, close);
    exporter.start("0.19.2");
    expect(r.token()).toBeUndefined();
    complete?.(); await tick();
    const token = r.token();
    expect(token).toBeDefined();
    for (let i = 0; i < 100; i++) r.record(token, 0, "dispatch", "enter");
    vi.spyOn(r, "time").mockReturnValue(60_000_000);
    exporter.drain();
    expect(writes).toHaveLength(2);
    const batch = writes[1]!.trim().split("\n").map(line => PhaseRecordSchema.parse(JSON.parse(line)));
    expect(batch).toHaveLength(64);
    expect(batch.filter(p => p.kind === "phase")).toHaveLength(62);
    expect(batch.filter(p => p.kind === "anchor")).toHaveLength(1);
    for (let i = 0; i < 1200; i++) r.record(token, 0, "dispatch", "enter");
    exporter.drain(); exporter.drain();
    expect(writes).toHaveLength(2);
    expect(r.pending).toBe(1024);
    expect(r.snapshotCounters().full).toBeGreaterThan(0);
    exporter.stop();
    expect(close).not.toHaveBeenCalled();
    expect(writes).toHaveLength(2);
    complete?.(); await tick();
    expect(writes).toHaveLength(3);
    expect(JSON.parse(writes[2]!)).toMatchObject({ kind: "summary", reason: "shutdown" });
    complete?.(); await tick();
    expect(close).toHaveBeenCalledOnce();
  });

  it.each(["throw", "reject"])("contains deferred sink %s, disables capture and warns once", async mode => {
    const r = new PhaseRecorder(false);
    const warn = vi.fn();
    const close = vi.fn(async () => {});
    const write = vi.fn(() => { if (mode === "throw") throw new Error("sink-canary"); return Promise.reject(new Error("sink-canary")); });
    const exporter = new PhaseExporter(r, write, close, warn);
    expect(() => exporter.start("0.19.2")).not.toThrow();
    await tick();
    exporter.drain(); exporter.stop(); exporter.drain();
    expect(warn).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(r.token()).toBeUndefined();
    expect(dispatch(request, () => 3, undefined, r)).toContain('"result":3');
  });

  it("contains schema/serialization and finalizer faults separately from oversize loss", async () => {
    const r = new PhaseRecorder(false);
    const warn = vi.fn();
    const close = vi.fn(async () => {});
    const exporter = new PhaseExporter(r, async () => {}, close, warn);
    exporter.start("0.19.2"); await tick();
    vi.spyOn(r, "metadata").mockImplementation(() => { throw new Error("serializer-canary"); });
    vi.spyOn(r, "summary").mockImplementation(() => { throw new Error("finalizer-canary"); });
    exporter.drain(); await tick();
    expect(r.snapshotCounters()).toMatchObject({ faults: 1, oversize: 0 });
    expect(close).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("never passes a recorder fault to the caller even if its fault finalizer also fails", () => {
    const r = new PhaseRecorder();
    vi.spyOn(r, "fault").mockImplementation(() => { throw new Error("finalizer"); });
    expect(() => diagnostic(r, () => { throw new Error("entry"); })).not.toThrow();
  });
});

it("measures BEGIN/body/COMMIT with a dedicated monotonic clock and leaves domain clocks untouched", () => {
  const db = new DatabaseSync(":memory:");
  const r = new PhaseRecorder();
  let mono = 0;
  vi.spyOn(r, "time").mockImplementation(() => mono);
  const now = vi.fn(() => "domain-time"), newId = vi.fn(() => "domain-id");
  const ctx = createHubRuntime({ db, phases: r, now, newId }).context;
  const exec = db.exec.bind(db);
  vi.spyOn(db, "exec").mockImplementation(sql => { if (sql === "BEGIN IMMEDIATE") mono += 250_000; if (sql === "COMMIT") mono += 300_000; exec(sql); });
  try {
    expect(transaction(ctx, () => { mono += 400_000; return "committed"; })).toBe("committed");
    const records = phases(r);
    for (const [phase, duration] of [["begin", 250_000], ["body", 400_000], ["commit", 300_000]] as const) {
      const enter = records.find(p => p.phase === phase && p.edge === "enter")!;
      const exit = records.find(p => p.phase === phase && p.edge === "exit")!;
      expect(exit.mono_us - enter.mono_us).toBe(duration);
    }
    expect(now).not.toHaveBeenCalled(); expect(newId).not.toHaveBeenCalled();
  } finally { db.close(); }
});

it("stops before sequence/ordinal repetition and makes an exhausted summary best effort", () => {
  for (const key of ["sequence", "dispatchOrdinal", "txOrdinal"]) {
    const r = new PhaseRecorder();
    Object.defineProperty(r, key, { value: Number.MAX_SAFE_INTEGER, writable: true });
    if (key === "sequence") {
      const token = r.token(); r.record(token, 0, "dispatch", "enter");
      expect(diagnostic(r, recorder => recorder.summary())).toBeUndefined();
    } else if (key === "dispatchOrdinal") expect(r.token()).toBeUndefined();
    else expect(r.transaction()).toBeUndefined();
    expect(r.reason).toBe("counter-limit");
    expect(r.pending).toBe(0);
  }
});

it("rejects an oversized serialized record without truncation and never activates a missing header", async () => {
  const r = new PhaseRecorder(false);
  const write = vi.fn(async () => {}), close = vi.fn(async () => {});
  const exporter = new PhaseExporter(r, write, close, () => {});
  vi.spyOn(JSON, "stringify").mockReturnValueOnce("x".repeat(512));
  exporter.start("0.19.2"); await tick();
  expect(r.snapshotCounters().oversize).toBe(1);
  expect(write).not.toHaveBeenCalled();
  expect(r.token()).toBeUndefined();
  expect(close).toHaveBeenCalledOnce();
});

it.each(["metadata", "encode"] as const)("accounts for drained and retained phases when %s throws before submission", async failure => {
  const r = new PhaseRecorder(false);
  const batches: string[] = [];
  const exporter = new PhaseExporter(r, async batch => { batches.push(batch); }, async () => {}, () => {});
  exporter.start("0.19.2"); await tick();
  const token = r.token();
  for (let index = 0; index < 70; index++) r.record(token, 0, "dispatch", "enter");
  if (failure === "metadata") vi.spyOn(r, "metadata").mockImplementationOnce(() => { throw new Error("metadata failure"); });
  else vi.spyOn(JSON, "stringify").mockImplementationOnce(() => { throw new Error("serialization failure"); });
  exporter.drain(); await tick();
  // 63 removed + seven retained phases; encoding also discards its one counters record.
  expect(r.snapshotCounters()).toMatchObject({ budget: failure === "metadata" ? 70 : 71, faults: 1, oversize: 0, export: 0 });
  expect(r.pending).toBe(0);
  expect(batches).toHaveLength(2);
  expect(JSON.parse(batches[1]!)).toMatchObject({ kind: "summary", reason: "recorder-fault", budget: failure === "metadata" ? 70 : 71, faults: 1 });
  expect(dispatch(request, () => 3, undefined, r)).toContain('"result":3');
});
