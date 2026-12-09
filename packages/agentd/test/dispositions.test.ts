import { afterEach, expect, it } from "vitest";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { startIpc } from "../src/ipc.js";
import { operationOwner } from "../src/operations.js";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createConformanceHarness, RemoteRpcError } from "@kommutator/hub/testing";
import { OperationBlocked, OperationStatus, OutboxInspection, OutboxDisposeResult, PROTOCOL_VERSION } from "@kommutator/protocol";
import { DaemonCore } from "../src/core.js";
import { Registry } from "../src/registry.js";
import { Dispositions, DISPOSITION_BYTES, DISPOSITION_LIMIT } from "../src/dispositions.js";
import { RpcError } from "../src/errors.js";
import type { HubTransport } from "../src/hub-link.js";
const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
async function fixture(path = ":memory:") {
  const hub = createConformanceHarness(); cleanup.push(async () => hub.close());
  const connection = hub.connect("host");
  const calls: string[] = [];
  let intercept: ((method: string) => Promise<void>) | undefined;
  const transport: HubTransport & { connected: boolean } = { connected: true, start() {}, async close() { connection.disconnect(); }, async request(method, params) {
    calls.push(method); await intercept?.(method);
    try { return connection.request(method, params); }
    catch (e) { if (e instanceof RemoteRpcError) throw new RpcError(e.code, e.message); throw e; }
  } };
  const core = new DaemonCore({ dbPath: path, transport, config: { host: "host", hub: "http://localhost:8787", key: "test-key-sixteen-characters" },
    isAlive: async () => true, processStart: async () => "birth", clock: { now: () => 1000, setTimeout: () => 1, clearTimeout() {} } });
  let closed = false;
  const closeCore = async () => { if (!closed) { closed = true; await core.close(); } };
  cleanup.push(closeCore);
  const shim = core.peer();
  await core.request(shim, "ipc.hello", { client: "shim", vendor: "codex", vendor_session_id: "root", pid: 123, cwd: "/repo", protocol_version: PROTOCOL_VERSION });
  const cli = core.peer();
  await core.request(cli, "ipc.hello", { client: "cli", pid: 124, cwd: "/repo", protocol_version: PROTOCOL_VERSION });
  const submit = async () => {
    const operation = randomUUID();
    const result = await core.request(shim, "operation.submit", { operation_id: operation, method: "message.send",
      params: { message: { to: ["absent@host"], body: "PRIVATE-PAYLOAD", origin: "agent", force_wake: false } } });
    expect(result).toMatchObject({ outcome: "blocked" });
    const id = core.registry.outbox().at(-1)!.id;
    return { id, operation };
  };
  const inspect = async (id: number) => OutboxInspection.parse(await core.request(cli, "outbox.inspect", { id }));
  const argumentsFor = async (id: number) => ({ id, revision: (await inspect(id)).revision, request_id: randomUUID(), reason: "work-reconciled", reference: "operator-ticket-1" });
  const apply = async (id: number) => { const args = await argumentsFor(id); return { args, result: OutboxDisposeResult.parse(await core.request(cli, "outbox.dispose", args)) }; };
  return { hub, core, closeCore, cli, shim, calls, submit, inspect, argumentsFor, apply, intercept: (fn: typeof intercept) => { intercept = fn; } };
}


// Synthetic old rows bypass admission only to model historical storage, never to resend.
async function historicalSend(f: Awaited<ReturnType<typeof fixture>>, tracked: boolean, to: string[], code = -32602) {
  const record = f.core.registry.all()[0]!;
  const replay = randomUUID();
  const operation = tracked ? await f.submit() : undefined;
  const id = operation?.id ?? f.core.registry.enqueue(record.key, "message.send", {}, 10);
  // Whitespace, omitted defaults and an unknown nested field must survive inspection verbatim.
  const raw = JSON.stringify({ message: { from: "sender@host", to, body: "PRIVATE-LEGACY-BODY", historical_extra: "retained" },
    session_id: record.session.id, idempotency_key: replay }, null, 2);
  f.core.registry.db.prepare("UPDATE outbox SET params=?, error=? WHERE id=?").run(raw, `RPC ${code}: PRIVATE-REJECTION`, id);
  if (operation) f.core.registry.db.prepare("UPDATE mutation_observations SET error=? WHERE outbox_id=?")
    .run(JSON.stringify({ category: "hub-rpc", code }), id);
  return { id, replay, raw, operation: operation?.operation };
}

it.each([
  { tracked: true, to: ["kommutator-feedback"], code: -32602 },
  { tracked: false, to: ["bare-handle"], code: -32602 },
  { tracked: true, to: ["topic:global", "bare-handle"], code: -32004 },
  { tracked: false, to: ["kommutator-feedback", "all"], code: -32009 },
])("disposes historical invalid destinations without altering evidence: $tracked $to $code", async ({ tracked, to, code }) => {
  const directory = await mkdtemp(join(tmpdir(), "kom-historical-disposition-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "state.db");
  const f = await fixture(path);
  const legacy = await historicalSend(f, tracked, to, code);
  const { id, replay, raw, operation } = legacy;
  const before = f.core.registry.outboxEntry(id);
  const observation = f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id);
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  const preview = await f.inspect(id);
  expect(preview).toMatchObject({ eligible: true, tracked, rejection_code: code, payload_digest: digest(raw), replay_digest: digest(replay) });
  const output = JSON.stringify(preview);
  for (const secret of ["PRIVATE-LEGACY-BODY", "PRIVATE-REJECTION", replay, ...to]) expect(output).not.toContain(secret);
  expect(output.length).toBeLessThan(2000);
  expect(f.core.status()).toMatchObject({ health: { state: "degraded", issues: ["Outbox has blocked entries; inspect their error before deciding whether to resend."] }, outbox_depth: 1, disposed_count: 0 });
  const calls = f.calls.length;
  const { args, result } = await f.apply(id);
  const audit = f.core.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id);
  expect(result).toMatchObject({ replayed: false, disposition: { state: "stopped" } });
  expect(audit).toMatchObject({ request_id: args.request_id, reason: "work-reconciled", actor: "local-cli" });
  await f.core.flush();
  expect(f.calls.length).toBe(calls);
  expect(f.core.registry.outboxEntry(id)).toEqual(before);
  expect(f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id)).toEqual(observation);
  expect(f.core.status()).toMatchObject({ health: { state: "healthy" }, outbox_depth: 0, disposed_count: 1 });
  if (operation) {
    const status = await f.core.request(f.shim, "operation.status", { operation_id: operation });
    expect(OperationBlocked.parse(status)).toMatchObject({ outcome: "blocked", operation_id: operation });
    expect(OperationStatus.parse(status)).not.toHaveProperty("disposition");
  }
  expect(await f.core.request(f.cli, "outbox.dispose", args)).toMatchObject({ replayed: true });
  await expect(f.core.request(f.cli, "outbox.dispose", { ...args, request_id: randomUUID() })).rejects.toThrow("not eligible");
  await f.closeCore();
  const registry = new Registry(path);
  try {
    expect(new Dispositions(registry, () => false, () => 2000).dispose(args)).toMatchObject({ replayed: true });
    expect(registry.outboxEntry(id)).toEqual(before);
    expect(registry.outbox()).toEqual([]);
    expect(registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id)).toEqual(audit);
    expect(registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id)).toEqual(observation);
  } finally { registry.close(); }
});

const legacyEnvelope = { message: { from: "sender@host", to: ["kommutator-feedback"], body: "body" }, idempotency_key: "11111111-1111-4111-8111-111111111111" };
const malformedHistoricalParams: Array<[string, string]> = [
  ["invalid JSON", "{"],
  ...([
    ["null envelope", null], ["array envelope", []], ["missing message", { idempotency_key: legacyEnvelope.idempotency_key }],
    ["missing replay", { message: legacyEnvelope.message }],
    ["invalid replay", { ...legacyEnvelope, idempotency_key: "bad" }],
    ["non-string replay", { ...legacyEnvelope, idempotency_key: 1 }],
    ["extra envelope field", { ...legacyEnvelope, extra: true }],
    ["non-string session", { ...legacyEnvelope, session_id: 1 }],
    ["overlong session", { ...legacyEnvelope, session_id: "x".repeat(65) }],
    ...([
      ["empty recipients", { to: [] }], ["too many recipients", { to: Array.from({ length: 21 }, () => "bare") }],
      ["non-string recipient", { to: [1] }], ["overlong recipient", { to: ["x".repeat(301)] }],
      ["missing body", { body: undefined }], ["non-string body", { body: 1 }], ["overlong body", { body: "x".repeat(64_001) }],
      ["invalid kind", { kind: "bad" }], ["empty ID", { id: "" }], ["invalid hops", { hops: -1 }],
    ] satisfies Array<[string, Record<string, unknown>]>).map(([name, patch]): [string, unknown] => [name, { ...legacyEnvelope, message: { ...legacyEnvelope.message, ...patch } }]),
  ] satisfies Array<[string, unknown]>).map(([name, params]): [string, string] => [name, JSON.stringify(params)]),
];
it.each(malformedHistoricalParams)("keeps historical address exception closed to %s", async (_name, raw) => {
  const f = await fixture(); const { id } = await historicalSend(f, false, ["kommutator-feedback"]);
  f.core.registry.db.prepare("UPDATE outbox SET params=? WHERE id=?").run(raw, id);
  const before = f.core.registry.outboxEntry(id);
  expect(await f.inspect(id)).toMatchObject({ eligible: false, ineligible_reason: "malformed-record" });
  await expect(f.apply(id)).rejects.toThrow("not eligible");
  expect(f.core.registry.outboxEntry(id)).toEqual(before);
  expect(f.core.registry.disposedCount()).toBe(0);
});

it.each(["missing-owner", "corrupt-owner", "observation", "not-rpc", "pending"])("preserves other historical eligibility guards: %s", async kind => {
  const f = await fixture(); const { id } = await historicalSend(f, true, ["kommutator-feedback"]);
  const db = f.core.registry.db;
  if (kind === "missing-owner") db.prepare("DELETE FROM sessions").run();
  if (kind === "corrupt-owner") db.prepare("UPDATE sessions SET record='{}'").run();
  if (kind === "observation") db.prepare("UPDATE mutation_observations SET outcome='confirmed' WHERE outbox_id=?").run(id);
  if (kind === "not-rpc") db.prepare("UPDATE outbox SET error='unknown' WHERE id=?").run(id);
  if (kind === "pending") db.prepare("UPDATE outbox SET error=NULL WHERE id=?").run(id);
  const before = f.core.registry.outboxEntry(id);
  expect(await f.inspect(id)).toMatchObject({ eligible: false });
  await expect(f.apply(id)).rejects.toThrow("not eligible");
  expect(f.core.registry.outboxEntry(id)).toEqual(before);
  expect(f.core.registry.disposedCount()).toBe(0);
});

it("retains row/replay/audit and strict old operation shape while removing only active health backlog", async () => {
  const f = await fixture(); const { id, operation } = await f.submit();
  const before = f.core.registry.outboxEntry(id); const observation = f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id);
  const preview = await f.inspect(id);
  expect(preview).toMatchObject({ eligible: true, tracked: true, operation_id: operation, rejection_code: -32004 });
  expect(JSON.stringify(preview)).not.toContain("PRIVATE-PAYLOAD");
  expect(JSON.stringify(preview)).not.toContain("unknown recipient handle");
  const calls = f.calls.length;
  const { args, result } = await f.apply(id);
  expect(result).toMatchObject({ replayed: false, disposition: { state: "stopped" } });
  await f.core.flush(); expect(f.calls.length).toBe(calls);
  expect(f.core.registry.outbox()).toEqual([]);
  expect(f.core.registry.outboxEntry(id)).toEqual(before);
  expect(f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id)).toEqual(observation);
  const status = await f.core.request(f.shim, "operation.status", { operation_id: operation });
  expect(OperationBlocked.parse(status)).toMatchObject({ outcome: "blocked", operation_id: operation });
  expect(OperationStatus.parse(status)).not.toHaveProperty("disposition");
  expect(f.core.status()).toMatchObject({ health: { state: "healthy" }, outbox_depth: 0, disposed_count: 1 });
  expect(await f.core.request(f.cli, "outbox.dispose", args)).toMatchObject({ replayed: true });
  await expect(f.core.request(f.cli, "outbox.dispose", { ...args, reference: "different" })).rejects.toThrow("different arguments");
  await expect(f.core.request(f.cli, "outbox.dispose", { ...args, request_id: randomUUID() })).rejects.toThrow("not eligible");
  expect(await f.inspect(id)).toMatchObject({ eligible: false, ineligible_reason: "disposed" });
});

it("accepts untracked board CAS and legacy sends, but never lifecycle or receipts", async () => {
  const f = await fixture(); const record = f.core.registry.all()[0]!;
  const board = f.core.registry.enqueue(record.key, "board.put", { topic: "global", key: "k", body: "private board", op_id: randomUUID(), if_version: 2 }, 10);
  f.core.registry.fail(board, "RPC -32009: CAS conflict");
  expect(await f.inspect(board)).toMatchObject({ eligible: true, tracked: false }); await f.apply(board);
  const legacy = f.core.registry.enqueue(record.key, "message.send", { message: { from: "sender@host", to: ["absent@host"], body: "legacy" }, idempotency_key: randomUUID() }, 20);
  f.core.registry.fail(legacy, "RPC -32004: private remote text");
  expect(await f.inspect(legacy)).toMatchObject({ eligible: true, tracked: false }); await f.apply(legacy);
  for (const method of ["receipt.mark", "session.upsert", "session.gone", "topic.join"]) {
    const id = f.core.registry.enqueue(record.key, method, {}, 10); f.core.registry.fail(id, "RPC -32004: nope");
    expect(await f.inspect(id)).toMatchObject({ eligible: false, ineligible_reason: "unsupported-method" });
    await expect(f.apply(id)).rejects.toThrow("not eligible");
  }
});

it.each([null, "replay horizon exceeded", "local session is missing", "arbitrary error"])("refuses non-RPC or pending work: %s", async error => {
  const f = await fixture(); const { id } = await f.submit();
  f.core.registry.db.prepare("UPDATE outbox SET error=? WHERE id=?").run(error, id);
  expect(await f.inspect(id)).toMatchObject({ eligible: false, ineligible_reason: "not-rpc-blocked" });
});

it("validates every argument and CLI authority before lookup", async () => {
  const f = await fixture(); const { id } = await f.submit();
  for (const args of [{ id: 0 }, { id: 1.2 }, { id: Number.MAX_SAFE_INTEGER + 1 }, { id, extra: "bad" }]) {
    await expect(f.core.request(f.cli, "outbox.inspect", args)).rejects.toThrow("invalid outbox");
  }
  await expect(f.core.request(f.shim, "outbox.inspect", { id })).rejects.toThrow("CLI");
  const hook = f.core.peer(); hook.hello = { ...f.cli.hello!, client: "hook" };
  await expect(f.core.request(hook, "outbox.dispose", await f.argumentsFor(id))).rejects.toThrow("CLI");
  for (const patch of [{ reference: "bad\ncontrol" }, { reason: "delivered" }, { revision: "a" }, { request_id: "not-uuid" }, { reference: "x".repeat(257) }, { extra: true }]) {
    await expect(f.core.request(f.cli, "outbox.dispose", { ...await f.argumentsFor(id), ...patch })).rejects.toThrow("invalid outbox");
  }
});

it.each(["row", "observation", "owner"])("invalidates full revision after %s mutation", async kind => {
  const f = await fixture(); const { id } = await f.submit(); const args = await f.argumentsFor(id);
  if (kind === "row") f.core.registry.db.prepare("UPDATE outbox SET created_at=created_at+1 WHERE id=?").run(id);
  if (kind === "observation") f.core.registry.db.prepare("UPDATE mutation_observations SET observed_at=observed_at+1 WHERE outbox_id=?").run(id);
  if (kind === "owner") { const row = f.core.registry.all()[0]!; row.session.status_line = "new"; f.core.registry.save(row); }
  await expect(f.core.request(f.cli, "outbox.dispose", args)).rejects.toThrow("revision changed");
  expect(f.core.registry.isDisposed(id)).toBe(false);
});

it("operator handles historical owners without granting a successor operation access", async () => {
  const f = await fixture(); const { id, operation } = await f.submit();
  const prior = f.core.registry.all()[0]!; const originalOwner = operationOwner(prior); prior.lifecycleEpoch = 12; prior.session.state = "gone"; f.core.registry.save(prior);
  expect(await f.inspect(id)).toMatchObject({ eligible: true }); await f.apply(id);
  expect(f.core.operations.status(operation, prior, 1000)).toEqual({ operation_id: operation, outcome: "unknown" });
  const audit = f.core.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id);
  const changed = { ...prior, lifecycleEpoch: 13 };
  f.core.operations.refresh(originalOwner, changed);
  expect(f.core.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id)).toEqual(audit);
});

it("keeps exact request replay across restart and invalidates unused previews", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kom-disposition-")); cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const f = await fixture(join(directory, "state.db")); const a = await f.submit(); const b = await f.submit();
  const unused = await f.argumentsFor(b.id); const { args } = await f.apply(a.id);
  const row = f.core.registry.outboxEntry(a.id);
  await f.closeCore();
  const registry = new Registry(join(directory, "state.db"));
  try {
    const restarted = new Dispositions(registry, () => false, () => 2000);
    expect(restarted.dispose(args)).toMatchObject({ replayed: true });
    expect(() => restarted.dispose(unused)).toThrow("revision changed");
    expect(registry.db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 6 });
    expect(registry.outboxEntry(a.id)).toEqual(row);
  } finally { registry.close(); }
});

it("fails closed for contradictory observations, missing owners and malformed replay parameters", async () => {
  const f = await fixture(); const { id } = await f.submit();
  const db = f.core.registry.db;
  db.prepare("UPDATE mutation_observations SET outcome='confirmed' WHERE outbox_id=?").run(id);
  expect(await f.inspect(id)).toMatchObject({ ineligible_reason: "contradictory-observation" });
  db.prepare("DELETE FROM mutation_observations WHERE outbox_id=?").run(id);
  db.prepare("UPDATE outbox SET params='{}' WHERE id=?").run(id);
  expect(await f.inspect(id)).toMatchObject({ ineligible_reason: "malformed-record" });
  db.prepare("DELETE FROM sessions").run();
  expect(await f.inspect(id)).toMatchObject({ ineligible_reason: "missing-session" });
});

it("enforces bounded audit count and bytes without deleting or changing active rows", async () => {
  const f = await fixture(); const { id } = await f.submit();
  const original = f.core.registry.outboxEntry(id);
  const db = f.core.registry.db;
  const record = f.core.registry.all()[0]!;
  const seed = f.core.registry.enqueue(record.key, "board.put", { topic: "global", key: "k", body: "", op_id: randomUUID() }, 0);
  f.core.registry.fail(seed, "RPC -32009: conflict"); await f.apply(seed);
  db.prepare("UPDATE outbox_dispositions SET charged_bytes=? WHERE outbox_id=?").run(DISPOSITION_BYTES, seed);
  await expect(f.apply(id)).rejects.toThrow("capacity"); expect(f.core.registry.outboxEntry(id)).toEqual(original);
  db.prepare("UPDATE outbox_dispositions SET charged_bytes=0").run();
  for (let i = 1; i < DISPOSITION_LIMIT; i++) {
    const rowId = f.core.registry.enqueue(record.key, "board.put", {}, 0);
    db.prepare("INSERT INTO outbox_dispositions VALUES(?,?,?,?,?,?,?,?,?)").run(rowId, randomUUID(), "a".repeat(64), 0, "work-reconciled", "seed", "local-cli", null, 0);
  }
  await expect(f.apply(id)).rejects.toThrow("capacity"); expect(f.core.registry.outboxEntry(id)).toEqual(original);
});

it("rejects inflight exact work without waiting for unrelated requests", async () => {
  const f = await fixture(); const blocked = await f.submit();
  let release!: () => void; let entered!: () => void;
  const started = new Promise<void>(r => { entered = r; }); const hold = new Promise<void>(r => { release = r; });
  f.intercept(async method => { if (method === "message.send") { entered(); await hold; } });
  const record = f.core.registry.all()[0]!;
  const id = f.core.registry.enqueue(record.key, "message.send", { message: { from: "sender@host", to: ["all"], body: "holding" }, idempotency_key: randomUUID() }, 1000);
  const flush = f.core.flush(); await started;
  // Even a concurrent local rejection marker cannot authorize disposal of a dispatched request.
  f.core.registry.fail(id, "RPC -32004: changed while dispatched");
  expect(await f.inspect(id)).toMatchObject({ ineligible_reason: "in-flight" });
  await expect(f.apply(id)).rejects.toThrow("not eligible");
  await f.apply(blocked.id); release(); await flush;
  expect(f.core.registry.isDisposed(blocked.id)).toBe(true);
});

it("refuses historical blocked work with a live waiter before that row is dispatched", async () => {
  const f = await fixture(); const record = f.core.registry.all()[0]!;
  let release!: () => void; let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const hold = new Promise<void>(resolve => { release = resolve; });
  f.intercept(async method => { if (method === "board.put") { entered(); await hold; } });
  f.core.registry.enqueue(record.key, "board.put", { topic: "global", key: "held", body: "unrelated", op_id: randomUUID() }, 1000);
  const flushing = f.core.flush(); await started;
  const operation = randomUUID();
  const pending = f.core.request(f.shim, "operation.submit", { operation_id: operation, method: "message.send",
    params: { message: { to: ["absent@host"], body: "waiting", origin: "agent", force_wake: false } } });
  const pendingOutcome = pending.then(result => ({ result }), (error: unknown) => ({ error }));
  try {
    await expect.poll(() => f.core.registry.outbox().find(row => row.method === "message.send")).toBeDefined();
    const id = f.core.registry.outbox().find(row => row.method === "message.send")!.id;
    // Model retained historical evidence while the admitted caller is still waiting on another row.
    const raw = JSON.stringify({ message: { from: "sender@host", to: ["bare-handle"], body: "waiting" }, idempotency_key: randomUUID() });
    f.core.registry.db.prepare("UPDATE outbox SET params=?, error='RPC -32602: historical rejection' WHERE id=?").run(raw, id);
    f.core.registry.db.prepare("UPDATE mutation_observations SET outcome='blocked', error=? WHERE outbox_id=?")
      .run(JSON.stringify({ category: "hub-rpc", code: -32602 }), id);
    const before = f.core.registry.outboxEntry(id);
    const observation = f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id);
    expect(f.calls).not.toContain("message.send");
    expect(await f.inspect(id)).toMatchObject({ eligible: false, ineligible_reason: "in-flight" });
    await expect(f.apply(id)).rejects.toThrow("not eligible");
    expect(f.core.registry.outboxEntry(id)).toEqual(before);
    expect(f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id)).toEqual(observation);
    expect(f.core.registry.disposedCount()).toBe(0);
    release(); await flushing;
    expect(await pendingOutcome).toMatchObject({ result: { outcome: "blocked", operation_id: operation } });
    expect(await f.inspect(id)).toMatchObject({ eligible: true });
    expect(f.calls).not.toContain("message.send");
    expect(f.core.registry.outboxEntry(id)).toEqual(before);
    expect(f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id)).toEqual(observation);
    expect(f.core.registry.disposedCount()).toBe(0);
  } finally { release(); await Promise.allSettled([flushing, pending]); }
});

it("migrates prior schema 5 transactionally without changing rows and fences older readers", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kom-disposition-migration-")); cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "state.db"); const first = new Registry(path);
  first.enqueue("old", "board.put", { op_id: "retained" }, 1);
  const before = first.outbox(); first.db.exec("DROP TABLE outbox_dispositions; PRAGMA user_version=5"); first.close();
  const next = new Registry(path); expect(next.outbox()).toEqual(before); expect(next.disposedCount()).toBe(0);
  expect(next.db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 6 });
  next.db.exec("PRAGMA user_version=7"); next.close(); expect(() => new Registry(path)).toThrow("unsupported");
});

it("rolls back a failed migration and releases the database handle immediately", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kom-disposition-failed-migration-")); cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "state.db");
  const db = new DatabaseSync(path);
  // A deliberately malformed prior table makes the migration's index creation fail.
  db.exec("CREATE TABLE mutation_observations(operation_id TEXT); PRAGMA user_version=5"); db.close();
  expect(() => new Registry(path)).toThrow();
  const check = new DatabaseSync(path);
  expect(check.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 5 });
  expect(check.prepare("SELECT name FROM sqlite_master WHERE name='outbox_dispositions'").get()).toBeUndefined();
  check.exec("BEGIN EXCLUSIVE; DROP TABLE mutation_observations; COMMIT"); check.close();
  const recovered = new Registry(path); expect(recovered.disposedCount()).toBe(0); recovered.close();
});

it("enforces hello and CLI authorization on the actual socket and rejects hub method forwarding", async () => {
  const f = await fixture(); const { id } = await f.submit();
  const directory = await mkdtemp(join(tmpdir(), "kom-disposition-socket-")); cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "ipc.sock");
  const server = await startIpc({ path, peer: () => f.core.peer(), disconnect: peer => f.core.disconnect(peer), request: (peer, method, params) => f.core.request(peer, method, params) });
  cleanup.push(() => server.close());
  const socket = connect(path); const lines = createInterface({ input: socket })[Symbol.asyncIterator]();
  cleanup.push(async () => { socket.destroy(); });
  let counter = 0;
  const call = async (method: string, params: unknown) => {
    socket.write(JSON.stringify({ jsonrpc: "2.0", id: ++counter, method, params }) + "\n");
    const reply = await lines.next(); if (reply.done) throw new Error("socket closed unexpectedly");
    return JSON.parse(reply.value) as { result?: unknown; error?: { message: string } };
  };
  expect(await call("outbox.inspect", { id })).toHaveProperty("error");
  await call("ipc.hello", { client: "cli", protocol_version: PROTOCOL_VERSION, pid: 125, cwd: "/repo" });
  const preview = OutboxInspection.parse((await call("outbox.inspect", { id })).result);
  expect(preview.eligible).toBe(true);
  expect(await call("outbox.dispose", { ...await f.argumentsFor(id), injected: true })).toHaveProperty("error");
  const args = { ...await f.argumentsFor(id), revision: preview.revision };
  expect(OutboxDisposeResult.parse((await call("outbox.dispose", args)).result).replayed).toBe(false);
  expect(OutboxDisposeResult.parse((await call("outbox.dispose", args)).result).replayed).toBe(true);
  expect(f.calls).not.toContain("outbox.dispose");
});

it.each([false, true])("preserves disposed rows if an obsolete callback completes (rejected=%s)", async rejected => {
  const f = await fixture();
  let release!: () => void; let entered!: () => void;
  const started = new Promise<void>(r => { entered = r; }); const hold = new Promise<void>(r => { release = r; });
  f.intercept(async method => { if (method === "board.put") { entered(); await hold; if (rejected) throw new RpcError(-32009, "late rejection"); } });
  const record = f.core.registry.all()[0]!;
  const id = f.core.registry.enqueue(record.key, "board.put", { topic: "global", key: "late", body: "payload", op_id: randomUUID() }, 1000);
  const flush = f.core.flush(); await started;
  f.core.registry.fail(id, "RPC -32009: prior rejection");
  // Model an obsolete callback independently of the primary busy fence; normal CLI rejects this state.
  const stale = new Dispositions(f.core.registry, () => false, () => 1000);
  const revision = stale.inspect({ id }).revision;
  stale.dispose({ id, revision, request_id: randomUUID(), reason: "work-reconciled", reference: "test-obsolete-callback" });
  const row = f.core.registry.outboxEntry(id);
  const audit = f.core.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id);
  release(); await flush;
  expect(f.core.registry.outboxEntry(id)).toEqual(row);
  expect(f.core.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id)).toEqual(audit);
  f.core.registry.updateParams(id, {}); f.core.registry.remove(id); f.core.registry.fail(id, "changed");
  expect(f.core.registry.outboxEntry(id)).toEqual(row);
});
