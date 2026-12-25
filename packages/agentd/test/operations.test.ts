import { afterEach, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { z } from "zod";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConformanceHarness, RemoteRpcError } from "@kommutator/hub/testing";
import { Methods, OperationStatus, PROTOCOL_VERSION, Results, Session } from "@kommutator/protocol";
import { DaemonCore, type IpcPeer } from "../src/core.js";
import { OfflineError, RpcError } from "../src/errors.js";
import { startIpc } from "../src/ipc.js";
import { OBSERVATION_TTL, RESULT_BYTES } from "../src/operations.js";
import type { HubTransport } from "../src/hub-link.js";
import type { LocalRecord } from "../src/registry.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
function savedWhen(core: DaemonCore, matches: (record: LocalRecord) => boolean): Promise<void> {
  const saved = deferred();
  const save = core.registry.save.bind(core.registry);
  const spy = vi.spyOn(core.registry, "save").mockImplementation(record => {
    save(record);
    if (matches(record)) { spy.mockRestore(); saved.resolve(); }
  });
  cleanup.push(async () => { spy.mockRestore(); });
  return saved.promise;
}
function drainOnCleanup(release: ReturnType<typeof deferred>, ...tasks: Promise<unknown>[]) {
  const settled = Promise.allSettled(tasks);
  cleanup.push(async () => { release.resolve(); await settled; });
}
async function fixture(path = ":memory:", sharedHub?: ReturnType<typeof createConformanceHarness>) {
  const hub = sharedHub ?? createConformanceHarness();
  if (!sharedHub) cleanup.push(async () => hub.close());
  const hubPeer = hub.connect("host");
  let lose: string | undefined;
  let after: ((method: string) => Promise<void>) | undefined;
  let malformed = false;
  let rejection: RpcError | undefined;
  let legacyReceipts = false;
  const calls: Array<{ method: string; params: unknown }> = [];
  const transport: HubTransport & { connected: boolean } = { connected: true, start() {}, async close() { hubPeer.disconnect(); }, async request(method, params) {
    calls.push({ method, params });
    if (!transport.connected) throw new OfflineError();
    if (rejection && method === "message.send") throw rejection;
    let result: unknown;
    try { result = hubPeer.request(method, params); } catch (error) {
      if (error instanceof RemoteRpcError) throw new RpcError(error.code, error.message); throw error;
    }
    if (lose === method) { lose = undefined; transport.connected = false; throw new OfflineError(); }
    await after?.(method);
    if (legacyReceipts && method === "receipt.mark") return { ok: true };
    return malformed && method === "message.send" ? { invalid: true } : result;
  } };
  let now = 100;
  let alive = true;
  let birth: string | undefined = "birth";
  let beforeProbe: (() => Promise<void>) | undefined;
  const core = new DaemonCore({ dbPath: path, transport, config: { host: "host", hub: "http://localhost:8787", key: "test-key-sixteen-characters" },
    processStart: async () => { await beforeProbe?.(); return birth; }, isAlive: async () => alive,
    clock: { now: () => now, setTimeout: () => 1, clearTimeout() {} } });
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await core.close(); } };
  cleanup.push(close);
  async function shim(root = "root-a", pid = 123): Promise<IpcPeer> {
    const peer = core.peer();
    await core.request(peer, "ipc.hello", { client: "shim", vendor: "codex", vendor_session_id: root, pid, cwd: "/repo", protocol_version: PROTOCOL_VERSION });
    return peer;
  }
  const submit = (peer: IpcPeer, operation_id: string = randomUUID(), to = "all") => core.request(peer, "operation.submit", {
    operation_id, method: "message.send", params: { message: { to: [to], body: "private-body", origin: "agent", force_wake: false } },
  });
  const status = async (peer: IpcPeer, operation_id: string) => OperationStatus.parse(await core.request(peer, "operation.status", { operation_id }));
  return { core, hub, transport, calls, shim, submit, status, close, reject: (error: RpcError) => { rejection = error; }, setTime: (time: number) => { now = time; },
    lose: (method: string) => { lose = method; }, after: (callback: typeof after) => { after = callback; }, malformed: () => { malformed = true; },
    legacyReceipts: () => { legacyReceipts = true; }, setAlive: (value: boolean) => { alive = value; }, setBirth: (value: string | undefined) => { birth = value; }, beforeProbe: (callback: typeof beforeProbe) => { beforeProbe = callback; } };
}

it("retains old-hub acknowledgement confirmation without inventing transition counts", async () => {
  const f = await fixture(); const peer = await f.shim(); f.legacyReceipts(); const id = randomUUID();
  expect(await f.core.request(peer, "operation.submit", {
    operation_id: id, method: "receipt.mark", params: { ids: ["unmatched-message"], state: "read" },
  })).toEqual({ ok: true, operation_id: id });
  const status = await f.status(peer, id);
  expect(status).toMatchObject({ outcome: "confirmed", method: "receipt.mark" });
  if (status.outcome !== "confirmed") throw new Error("missing confirmation");
  expect(status.result).toEqual({ ok: true });
  expect(f.core.registry.outbox()).toEqual([]);
});

it("recovers a committed send still queued at restart without changing its replay identity", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kom-queued-operation-")); cleanup.push(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "state.db"); const first = await fixture(path); const peer = await first.shim(); const id = randomUUID();
  first.lose("message.send"); await first.submit(peer, id);
  const pending = first.core.registry.outbox();
  expect(pending).toHaveLength(1);
  expect(await first.status(peer, id)).toMatchObject({ outcome: "queued" });
  await first.close();
  const restored = await fixture(path, first.hub); restored.transport.connected = false;
  await restored.core.start(); const same = await restored.shim();
  expect(await restored.status(same, id)).toMatchObject({ outcome: "queued" });
  expect(restored.core.registry.outbox().filter(row => row.method === "message.send")).toEqual(pending);
  restored.transport.connected = true; await restored.core.flush();
  expect(await restored.status(same, id)).toMatchObject({ outcome: "confirmed", result: { replayed: true } });
  const original = first.calls.find(call => call.method === "message.send");
  expect(restored.calls.filter(call => call.method === "message.send")).toEqual([original]);
  expect(restored.core.registry.outbox()).toEqual([]);
});

it.each(["birth", "generation", "epoch", "session"] as const)("rejects tracked lookup after the pinned %s changes without disclosing either ID", async changed => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID(); await f.submit(peer, id);
  const record = f.core.registry.get(peer.key ?? ""); if (!record) throw new Error("missing owner");
  if (changed === "birth") record.processStartedAt = "replacement-birth";
  if (changed === "generation") record.ownerGeneration = 1;
  if (changed === "epoch") record.lifecycleEpoch = (record.lifecycleEpoch ?? 0) + 1;
  if (changed === "session") record.session.id = randomUUID();
  f.core.registry.save(record);
  const before = f.calls.length; const outbox = f.core.registry.outbox();
  for (const operationId of [id, randomUUID()]) {
    await expect(f.status(peer, operationId)).rejects.toMatchObject({ code: -32020 });
  }
  expect(f.calls).toHaveLength(before); expect(f.core.registry.outbox()).toEqual(outbox);
});

it("reconciles a committed send with lost acknowledgement using exactly its original replay key", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  f.lose("message.send");
  expect(await f.submit(peer, id)).toMatchObject({ status: "queued", operation_id: id });
  expect(await f.status(peer, id)).toMatchObject({ outcome: "queued" });
  const before = f.calls.length;
  await f.status(peer, id); expect(f.calls).toHaveLength(before);
  f.transport.connected = true; await f.core.flush();
  expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed", result: { replayed: true } });
  const sends = f.calls.filter(call => call.method === "message.send");
  expect(sends).toHaveLength(2); expect(sends[0]?.params).toEqual(sends[1]?.params);
  expect(f.core.registry.outbox()).toHaveLength(0);
  const journal = JSON.stringify(f.core.registry.db.prepare("SELECT * FROM mutation_observations").all());
  expect(journal).not.toContain("private-body"); expect(journal).not.toContain("test-key");
});

it("records ack counts from the last confirmed attempt after a committed reply is lost", async () => {
  const f = await fixture(); const peer = await f.shim();
  const handle = f.core.registry.get(peer.key ?? "")?.session.handle;
  const sent = Results["send.local"].parse(await f.submit(peer, randomUUID(), handle ?? "missing@host"));
  if (sent.status !== "sent") throw new Error("missing sent result");
  const id = randomUUID(); f.lose("receipt.mark");
  await f.core.request(peer, "operation.submit", { operation_id: id, method: "receipt.mark", params: { ids: [sent.id], state: "read" } });
  f.transport.connected = true; await f.core.flush();
  expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed", result: { ok: true, counts: { requested: 1, marked_read: 0, already_read: 1 } } });
  const row = f.core.registry.db.prepare("SELECT * FROM mutation_observations WHERE operation_id=?").get(id);
  expect(JSON.stringify(row)).not.toContain(sent.id);
});

it("keeps confirmation query local while a hub response is pending and preserves the final result", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID(); const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const pending = f.submit(peer, id); await entered.promise;
  expect(await f.status(peer, id)).toMatchObject({ outcome: "queued" });
  release.resolve(); expect(await pending).toMatchObject({ status: "sent", operation_id: id });
  expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed" });
});

it("fences an older Codex connection after same-root process replacement, including a waiting submit", async () => {
  const f = await fixture(); const old = await f.shim(); const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const pending = f.submit(old); const rejected = expect(pending).rejects.toThrow(/owner.*changed/); await entered.promise;
  const replaced = savedWhen(f.core, record => record.key === old.key && record.pid === 456);
  const replacement = f.shim("root-a", 456);
  drainOnCleanup(release, rejected, replacement);
  await replaced;
  expect(f.core.registry.get(old.key ?? "")?.pid).toBe(456);
  release.resolve(); await rejected; const fresh = await replacement;
  const id = randomUUID(); await f.submit(fresh, id);
  await expect(f.status(old, id)).rejects.toThrow(/owner.*changed/);
  expect(await f.status(fresh, id)).toMatchObject({ outcome: "confirmed" });
  await expect(f.submit(old)).rejects.toThrow(/owner.*changed/);
});

it("returns identical unknown observations to another root and to missing IDs", async () => {
  const f = await fixture(); const a = await f.shim(); const b = await f.shim("root-b", 456); const id = randomUUID();
  await f.submit(a, id);
  expect(await f.status(b, id)).toEqual({ operation_id: id, outcome: "unknown" });
  expect(await f.status(b, randomUUID())).toMatchObject({ outcome: "unknown" });
});

it("attaches registration once after offline admission and survives a same-owner daemon restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "kom-operations-")); cleanup.push(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "state.db"); const f = await fixture(path); f.transport.connected = false;
  const peer = await f.shim(); const id = randomUUID(); await f.submit(peer, id);
  expect(await f.status(peer, id)).toMatchObject({ outcome: "queued" });
  f.transport.connected = true; await f.core.flush();
  expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed" });
  await f.close(); const restored = await fixture(path, f.hub); await restored.core.start(); const same = await restored.shim();
  expect(await restored.status(same, id)).toMatchObject({ outcome: "confirmed" });
});

it("rejects malformed envelopes, injected authority, duplicate correlation and invalid addresses before enqueue", async () => {
  const f = await fixture(); const peer = await f.shim(); f.transport.connected = false; const id = randomUUID(); await f.submit(peer, id);
  const before = f.core.registry.outbox();
  await expect(f.submit(peer, id)).rejects.toThrow(/already retained/);
  await expect(f.submit(peer, randomUUID(), "bare-topic")).rejects.toThrow(/invalid/);
  await expect(f.submit(peer, "bad-id")).rejects.toThrow(/invalid/);
  await expect(f.core.request(peer, "operation.submit", { operation_id: randomUUID(), method: "receipt.mark", params: { ids: ["x"], state: "read", session_id: "other" } })).rejects.toThrow(/invalid/);
  expect(f.core.registry.outbox()).toEqual(before);
});

it("never confirms or dequeues a malformed successful hub result", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID(); f.malformed();
  expect(await f.submit(peer, id)).toMatchObject({ status: "queued" });
  expect(await f.status(peer, id)).toMatchObject({ outcome: "queued" });
  expect(f.core.registry.outbox()).toHaveLength(1);
});

it("retains safe blocked evidence for hub errors and replay horizon without raw error text", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  expect(await f.submit(peer, id, "missing@host")).toMatchObject({ outcome: "blocked", error: { category: "hub-rpc", code: -32004, reason: "recipient-not-found" } });
  expect(await f.status(peer, id)).toMatchObject({ outcome: "blocked", error: { category: "hub-rpc" } });
  const queued = randomUUID(); f.transport.connected = false; await f.submit(peer, queued);
  f.setTime(8 * OBSERVATION_TTL); f.transport.connected = true; await f.core.flush();
  expect(await f.status(peer, queued)).toMatchObject({ outcome: "blocked", error: { category: "replay-horizon" } });
});

it("returns before unrelated completions while retaining only 256 confirmed observations", async () => {
  const f = await fixture(); const peer = await f.shim(); const first = randomUUID(); const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const initial = f.submit(peer, first); await entered.promise;
  const pending = Array.from({ length: 257 }, () => f.submit(peer));
  for (let i = 0; i < 50; i++) await Promise.resolve();
  release.resolve(); await Promise.all(pending);
  expect(await initial).toMatchObject({ operation_id: first, status: "sent" });
  expect(await f.status(peer, first)).toEqual({ operation_id: first, outcome: "unknown" });
  expect(f.core.registry.outbox()).toHaveLength(0);
  expect(f.core.registry.db.prepare("SELECT count(*) AS n FROM mutation_observations").get()).toMatchObject({ n: 256 });
});

it("expires confirmation without changing replay authority and requires an extant row for queued", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID(); await f.submit(peer, id);
  f.setTime(OBSERVATION_TTL + 100); expect(await f.status(peer, id)).toMatchObject({ outcome: "unknown" });
  f.transport.connected = false; const queued = randomUUID(); await f.submit(peer, queued);
  const row = f.core.registry.outbox()[0]; if (!row) throw new Error("missing queued row");
  f.core.registry.remove(row.id);
  expect(await f.status(peer, queued)).toEqual({ operation_id: queued, outcome: "unknown" });
});

it("compacts oversized send confirmation at the UTF-8 boundary into a typed result", async () => {
  const f = await fixture(); const peer = await f.shim(); f.transport.connected = false;
  const id = randomUUID(); await f.submit(peer, id); const entry = f.core.registry.outbox()[0]; if (!entry) throw new Error("missing entry");
  const result = { id: "message", wake_suppressed: "hop-limit", replayed: false, deliveries: Object.fromEntries(Array.from({ length: 4000 }, (_, i) => [`session-${i}`, "unread"])) };
  expect(Buffer.byteLength(JSON.stringify(result))).toBeGreaterThan(RESULT_BYTES);
  f.core.registry.transaction(() => { f.core.operations.confirm(entry.id, result, 100); f.core.registry.remove(entry.id); });
  expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed", result: { id: "message", wake_suppressed: "hop-limit", replayed: false, deliveries_omitted: true } });
});

it("rejects new tracked work atomically when unresolved observations fill capacity", async () => {
  const f = await fixture(); const peer = await f.shim(); f.transport.connected = false;
  const retained = randomUUID(); await f.submit(peer, retained);
  const record = f.core.registry.get(peer.key ?? ""); if (!record) throw new Error("missing owner");
  const template = f.core.registry.db.prepare("SELECT owner,session_id FROM mutation_observations").get();
  if (!template) throw new Error("missing template");
  f.core.registry.transaction(() => {
    for (let i = 1; i < 4096; i++) {
      const outbox = f.core.registry.enqueue(record.key, "receipt.mark", { ids: ["retained"], state: "read" }, 100);
      f.core.registry.db.prepare("INSERT INTO mutation_observations VALUES(?,?,?,?,?,?,?,?,NULL,NULL)")
        .run(randomUUID(), String(template.owner), typeof template.session_id === "string" ? template.session_id : null, "receipt.mark", outbox, 100, 100, "queued");
    }
  });
  const before = f.core.registry.outbox().length;
  await expect(f.submit(peer)).rejects.toThrow(/capacity/);
  expect(f.core.registry.outbox()).toHaveLength(before);
  expect(await f.status(peer, retained)).toMatchObject({ outcome: "queued" });
});

it("rolls back admission and settlement together when persistence fails", async () => {
  const f = await fixture(); const peer = await f.shim(); f.transport.connected = false;
  f.core.registry.db.exec("CREATE TRIGGER reject_observation BEFORE INSERT ON mutation_observations BEGIN SELECT RAISE(ABORT, 'injected persistence error'); END");
  await expect(f.submit(peer)).rejects.toThrow(/injected persistence/);
  expect(f.core.registry.outbox()).toHaveLength(0);
  f.core.registry.db.exec("DROP TRIGGER reject_observation");
  const id = randomUUID(); await f.submit(peer, id);
  f.core.registry.db.exec("CREATE TRIGGER reject_dequeue BEFORE DELETE ON outbox BEGIN SELECT RAISE(ABORT, 'injected settlement error'); END");
  f.transport.connected = true; await f.core.flush();
  expect(await f.status(peer, id)).toMatchObject({ outcome: "queued" });
  expect(f.core.registry.outbox()).toHaveLength(1);
  f.core.registry.db.exec("DROP TRIGGER reject_dequeue"); await f.core.flush();
  expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed", result: { replayed: true } });
});

it("preserves the exact 65536-byte result and compacts one byte beyond it", async () => {
  const f = await fixture(); const peer = await f.shim(); f.transport.connected = false;
  const deliveries: Record<string, "unread"> = {};
  let result = { id: "x", replayed: false, deliveries };
  let size = Buffer.byteLength(JSON.stringify(result));
  // Each extra delivery costs key length + 12 bytes, except the first comma.
  while (size + 76 < RESULT_BYTES) {
    const key = `session-${Object.keys(deliveries).length}`.padEnd(64, "x"); deliveries[key] = "unread";
    size = Buffer.byteLength(JSON.stringify(result));
  }
  const remaining = RESULT_BYTES - size;
  if (remaining >= 13) deliveries["z".repeat(remaining - 12)] = "unread";
  else result = { ...result, id: "x".repeat(remaining + 1) };
  expect(Buffer.byteLength(JSON.stringify(result))).toBe(RESULT_BYTES);
  for (const extra of [false, true]) {
    const id = randomUUID(); await f.submit(peer, id); const entry = f.core.registry.outbox().at(-1); if (!entry) throw new Error("missing entry");
    const value = { ...result, id: result.id + (extra ? "x" : "") };
    f.core.registry.transaction(() => { f.core.operations.confirm(entry.id, value, 100); f.core.registry.remove(entry.id); });
    const status = await f.status(peer, id);
    expect(status).toMatchObject({ outcome: "confirmed" });
    if (status.outcome !== "confirmed") throw new Error("missing confirmation");
    expect("deliveries_omitted" in status.result).toBe(extra);
    expect(Buffer.byteLength(JSON.stringify(status.result))).toBeLessThanOrEqual(RESULT_BYTES);
  }
});

it("pins before hello's flush and never enables tracking for an incomplete or replaced hello", async () => {
  const f = await fixture(); const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "session.upsert") { entered.resolve(); await release.promise; } });
  const old = f.core.peer();
  const hello = f.core.request(old, "ipc.hello", { client: "shim", vendor: "codex", vendor_session_id: "same-root", pid: 123, cwd: "/repo", protocol_version: PROTOCOL_VERSION });
  await entered.promise;
  await expect(f.status(old, randomUUID())).rejects.toThrow(/owner.*unavailable/);
  const replaced = savedWhen(f.core, record => record.key === old.key && record.pid === 456);
  const next = f.shim("same-root", 456);
  drainOnCleanup(release, hello, next);
  await replaced;
  expect(f.core.registry.get(old.key ?? "")?.pid).toBe(456);
  release.resolve(); await hello; const fresh = await next;
  await expect(f.submit(old)).rejects.toThrow(/owner.*unavailable/);
  expect(await f.submit(fresh)).toMatchObject({ status: "sent" });
});

it("answers strict CLI runtime compatibility without reconciliation, flush or owner mutation", async () => {
  const f = await fixture(); const shim = await f.shim();
  f.transport.connected = false; await f.submit(shim); f.transport.connected = true;
  const before = f.core.registry.outbox(); const calls = f.calls.length;
  const cli = f.core.peer(); await f.core.request(cli, "ipc.hello", { client: "cli", pid: 456, cwd: "/repo", protocol_version: PROTOCOL_VERSION });
  expect(await f.core.request(cli, "daemon.runtime", {})).toMatchObject({ runtime_contract: 4, daemon: { version: expect.any(String) } });
  await expect(f.core.request(cli, "daemon.runtime", { caller: "other" })).rejects.toThrow(/invalid/);
  await expect(f.core.request(shim, "daemon.runtime", {})).rejects.toThrow(/CLI/);
  expect(f.calls).toHaveLength(calls); expect(f.core.registry.outbox()).toEqual(before);
});

async function claude(f: Awaited<ReturnType<typeof fixture>>, generation: number, vendorId = "conversation-a", pid = 321, endpoint?: string) {
  const hello = { vendor: "claude-code", vendor_session_id: vendorId, pid: pid + 1, ppid: pid,
    owner_generation: generation, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION, ...(endpoint ? { endpoint } : {}) };
  const hook = f.core.peer(); await f.core.request(hook, "ipc.hello", { ...hello, client: "hook" });
  const peer = f.core.peer(); await f.core.request(peer, "ipc.hello", { ...hello, client: "shim" });
  return { hook, peer };
}

it("preserves operation lookup through continuous Claude refresh while fencing old peers", async () => {
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID();
  await f.submit(original.peer, id); const before = await f.status(original.peer, id);
  const refreshed = await claude(f, 2);
  expect(await f.status(refreshed.peer, id)).toEqual(before);
  await expect(f.status(original.peer, id)).rejects.toMatchObject({ code: -32020 });
  await expect(f.submit(original.peer)).rejects.toMatchObject({ code: -32020 });
  const again = await claude(f, 3);
  expect(await f.status(again.peer, id)).toEqual(before);
  expect(f.calls.filter(call => call.method === "message.send")).toHaveLength(1);
});

it("preserves offline queued operation replay through continuous Claude refresh", async () => {
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID();
  f.transport.connected = false; await f.submit(original.peer, id);
  const queued = f.core.registry.outbox(); const refreshed = await claude(f, 2);
  expect(await f.status(refreshed.peer, id)).toMatchObject({ outcome: "queued" });
  expect(f.core.registry.outbox()).toEqual(queued);
  f.transport.connected = true; await f.core.flush();
  expect(await f.status(refreshed.peer, id)).toMatchObject({ outcome: "confirmed" });
  expect(f.calls.filter(call => call.method === "message.send")).toHaveLength(1);
});

it.each(["switch-back", "ended", "replacement", "missed-middle-hook"] as const)("does not transfer observations across %s", async boundary => {
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID(); await f.submit(original.peer, id);
  if (boundary === "switch-back") await claude(f, 2, "conversation-b");
  if (boundary === "ended") await f.core.request(original.hook, "session.gone", {});
  const fresh = await claude(f, boundary === "switch-back" || boundary === "missed-middle-hook" ? 3 : 2, "conversation-a", boundary === "replacement" ? 654 : 321);
  expect(await f.status(fresh.peer, id)).toEqual({ operation_id: id, outcome: "unknown" });
});

it("returns a durable operation settlement without waiting for unrelated queued work", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  const ownEntered = deferred(), releaseOwn = deferred(), unrelatedEntered = deferred(), releaseUnrelated = deferred();
  let sends = 0;
  f.after(async method => {
    if (method !== "message.send") return;
    if (++sends === 1) { ownEntered.resolve(); await releaseOwn.promise; }
    else { unrelatedEntered.resolve(); await releaseUnrelated.promise; }
  });
  const pending = f.submit(peer, id); await ownEntered.promise;
  const other = f.submit(peer); releaseOwn.resolve(); await unrelatedEntered.promise;
  try {
    expect(await f.status(peer, id)).toMatchObject({ outcome: "confirmed" });
    const completion = await Promise.race([pending.then(() => "settled"), new Promise(resolve => setTimeout(() => resolve("still-waiting"), 100))]);
    expect(completion).toBe("settled");
  } finally { releaseUnrelated.resolve(); await Promise.all([pending, other]); }
});

it("transfers pending observation settlement but does not reauthorize its original peer", async () => {
  const f = await fixture(); const old = await claude(f, 1); const id = randomUUID();
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const pending = f.submit(old.peer, id); const fenced = expect(pending).rejects.toMatchObject({ code: -32020 });
  drainOnCleanup(release, fenced);
  await entered.promise;
  const saved = savedWhen(f.core, record => record.key === old.peer.key && record.pid === 321 && record.ownerGeneration === 2);
  const refreshed = claude(f, 2);
  drainOnCleanup(release, refreshed);
  await saved;
  expect(f.core.registry.get(old.peer.key ?? "")?.ownerGeneration).toBe(2);
  release.resolve(); await fenced; const current = await refreshed;
  expect(await f.status(current.peer, id)).toMatchObject({ outcome: "confirmed" });
  expect(f.calls.filter(call => call.method === "message.send")).toHaveLength(1);
});

it.each(["disconnect", "shutdown"] as const)("cancels a submit waiter on %s without dropping admitted work", async action => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const pending = f.submit(peer, id); const rejected = expect(pending).rejects.toMatchObject({ code: action === "shutdown" ? -32031 : -32020 });
  await entered.promise;
  const close = action === "shutdown" ? f.close() : undefined;
  if (action === "disconnect") f.core.disconnect(peer);
  await rejected;
  expect(f.core.registry.outbox().filter(row => row.method === "message.send")).toHaveLength(1);
  release.resolve(); if (close) await close; else await f.core.flush();
});

it("does not transfer observations after a liveness retirement or unavailable birth", async () => {
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID(); await f.submit(original.peer, id);
  f.setBirth(undefined); await expect(claude(f, 2)).rejects.toMatchObject({ code: -32020 });
  f.setBirth("birth"); f.setAlive(false); await f.core.sweep(); f.setAlive(true);
  const current = await claude(f, 2);
  expect(await f.status(current.peer, id)).toEqual({ operation_id: id, outcome: "unknown" });
});

it("rolls observation transfer and refreshed registration back together on database failure", async () => {
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID(); await f.submit(original.peer, id);
  const before = f.core.registry.get(original.peer.key ?? "");
  f.core.registry.db.exec("CREATE TRIGGER fail_refresh BEFORE UPDATE OF owner ON mutation_observations BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");
  await expect(claude(f, 2)).rejects.toThrow("fixture rollback");
  expect(f.core.registry.get(original.peer.key ?? "")).toEqual(before);
  expect(await f.status(original.peer, id)).toMatchObject({ outcome: "confirmed" });
});

it("attaches the registration UUID when its delayed ACK crosses a continuous refresh", async () => {
  const f = await fixture(); f.transport.connected = false;
  const old = await claude(f, 1); const id = randomUUID(); await f.submit(old.peer, id);
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "session.upsert") { entered.resolve(); await release.promise; } });
  f.transport.connected = true; const flush = f.core.flush(); await entered.promise;
  const saved = savedWhen(f.core, record => record.key === old.peer.key && record.pid === 321 && record.ownerGeneration === 2);
  const refreshed = claude(f, 2);
  drainOnCleanup(release, refreshed);
  await saved;
  expect(f.core.registry.get(old.peer.key ?? "")?.ownerGeneration).toBe(2);
  release.resolve(); await flush; const current = await refreshed;
  expect(await f.status(current.peer, id)).toMatchObject({ outcome: "confirmed" });
  expect(f.calls.filter(call => call.method === "message.send")).toHaveLength(1);
});

it.each(["switch-back", "missed-middle-hook"] as const)("does not attach predecessor observations after delayed registration with %s", async boundary => {
  const f = await fixture(); f.transport.connected = false;
  const old = await claude(f, 1); const id = randomUUID(); await f.submit(old.peer, id);
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "session.upsert") { entered.resolve(); await release.promise; } });
  f.transport.connected = true; const flush = f.core.flush(); await entered.promise;
  const middleSaved = boundary === "switch-back" ? savedWhen(f.core, record =>
    record.session.vendor_session_id === "conversation-b" && record.pid === 321 && record.ownerGeneration === 2) : undefined;
  const middle = boundary === "switch-back" ? expect(claude(f, 2, "conversation-b")).rejects.toMatchObject({ code: -32020 }) : undefined;
  if (middle) drainOnCleanup(release, middle);
  await middleSaved;
  const saved = savedWhen(f.core, record => record.key === old.peer.key && record.pid === 321 && record.ownerGeneration === 3);
  const refreshed = claude(f, 3);
  drainOnCleanup(release, flush, refreshed);
  await saved;
  release.resolve(); await flush; await middle; const current = await refreshed;
  expect(await f.status(current.peer, id)).toEqual({ operation_id: id, outcome: "unknown" });
});


it("does not transfer observations when a refresh first introduces an endpoint", async () => {
  const f = await fixture(); const old = await claude(f, 1); const id = randomUUID(); await f.submit(old.peer, id);
  const current = await claude(f, 2, "conversation-a", 321, "/fixture-new-endpoint.sock");
  expect(await f.status(current.peer, id)).toEqual({ operation_id: id, outcome: "unknown" });
});


it("returns the same owner-scoped membership rejection on initial submit and lookup", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  const result = await f.submit(peer, id, "topic:not-joined");
  expect(result).toMatchObject({ operation_id: id, outcome: "blocked", method: "message.send",
    error: { category: "hub-rpc", code: -32001, reason: "topic-membership-required" } });
  expect(await f.status(peer, id)).toEqual(result);
  const retained = f.core.registry.outbox();
  expect(retained).toHaveLength(1);
  const other = await f.shim("other-root", 456);
  expect(await f.status(other, id)).toEqual({ operation_id: id, outcome: "unknown" });
  expect(f.core.registry.outbox()).toEqual(retained);
});


it.each([
  [-32004, "unknown recipient handle", "recipient-not-found"],
  [-32004, "reply parent is not accessible; use the full message ID returned by inbox or read (prefixes are not supported)", "reply-parent-unavailable"],
  [-32602, "@project requires a registered project; inspect whoami and correct the session project registration", "project-registration-required"],
] as const)("projects only the fixed reason for RPC %s %s", async (code, message, reason) => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  f.reject(new RpcError(code, message));
  expect(await f.submit(peer, id)).toMatchObject({ outcome: "blocked", error: { category: "hub-rpc", code, reason } });
  const stored = f.core.registry.db.prepare("SELECT error FROM mutation_observations WHERE operation_id=?").get(id);
  expect(stored).toEqual({ error: JSON.stringify({ category: "hub-rpc", code }) });
  expect(await f.status(peer, id)).toMatchObject({ outcome: "blocked", error: { reason } });
});

it.each([
  [-32004, "topic membership required"],
  [-32001, "topic membership required private-server-detail"],
  [-32001, "private-server-detail"],
] as const)("keeps unknown or mismatched RPC %s text out of observations", async (code, message) => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  f.reject(new RpcError(code, message));
  const result = await f.submit(peer, id);
  expect(result).toMatchObject({ outcome: "blocked", error: { category: "hub-rpc", code } });
  expect(result).not.toHaveProperty("error.reason");
  expect(JSON.stringify(result)).not.toContain(message);
  expect(await f.status(peer, id)).toEqual(result);
});


it("retains the original queued command when a later rejection follows a lost commit response", async () => {
  const f = await fixture(); const peer = await f.shim(); const id = randomUUID();
  f.lose("message.send"); await f.submit(peer, id);
  const original = f.core.registry.outbox()[0];
  if (!original) throw new Error("missing queued command");
  f.reject(new RpcError(-32001, "topic membership required")); f.transport.connected = true;
  await f.core.flush();
  expect(await f.status(peer, id)).toMatchObject({ outcome: "blocked", error: { reason: "topic-membership-required" } });
  expect(f.core.registry.outbox()[0]).toMatchObject({ id: original.id, params: original.params });
  const sends = f.calls.filter(call => call.method === "message.send");
  expect(sends).toHaveLength(2); expect(sends[1]?.params).toEqual(sends[0]?.params);
});

it("rebinds a registered Claude owner for local lookup while unrelated hub work is stalled", async () => {
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID();
  await f.submit(original.peer, id); const before = await f.status(original.peer, id);
  const other = await f.shim("unrelated-root", 789);
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const sending = f.submit(other); await entered.promise;
  const queued = f.core.registry.outbox(); const calls = f.calls.length;
  const rebound = f.core.peer();
  let ready = false;
  const hello = f.core.request(rebound, "ipc.hello", { client: "shim", vendor: "claude-code", vendor_session_id: "conversation-a",
    pid: 322, ppid: 321, owner_generation: 1, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION }).then(value => { ready = true; return value; });
  drainOnCleanup(release, sending, hello);
  await vi.waitFor(() => expect(ready).toBe(true), { timeout: 250, interval: 5 });
  expect(await hello).toMatchObject({ bound: true });
  expect(await f.status(rebound, id)).toEqual(before);
  expect(f.core.registry.outbox()).toEqual(queued);
  expect(f.calls).toHaveLength(calls);
  release.resolve(); await sending;
});


it.each(["birth", "generation", "epoch", "session", "retirement", "endpoint", "cwd", "project", "disconnect", "shutdown"] as const)(
  "fences local Claude rebind when %s changes during its fresh process probe", async changed => {
    const f = await fixture(); const original = await claude(f, 1); const id = randomUUID();
    await f.submit(original.peer, id);
    const rebound = f.core.peer(); let probes = 0;
    f.beforeProbe(async () => {
      if (++probes !== 2) return;
      if (changed === "birth") { f.setBirth("replacement"); return; }
      if (changed === "disconnect") { f.core.disconnect(rebound); return; }
      if (changed === "shutdown") { await f.close(); return; }
      const record = f.core.registry.get(original.peer.key ?? ""); if (!record) throw new Error("missing owner");
      if (changed === "generation") record.ownerGeneration = 2;
      if (changed === "epoch") record.lifecycleEpoch = (record.lifecycleEpoch ?? 0) + 1;
      if (changed === "session") record.session.id = randomUUID();
      if (changed === "retirement") record.session.state = "gone";
      if (changed === "endpoint") record.endpoint = "/different.sock";
      if (changed === "cwd") record.session.cwd = "/different";
      if (changed === "project") record.session.project_key = "different-project";
      f.core.registry.save(record);
    });
    await expect(f.core.request(rebound, "ipc.hello", { client: "shim", vendor: "claude-code", vendor_session_id: "conversation-a",
      pid: 322, ppid: 321, owner_generation: 1, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION })).rejects.toThrow();
    expect(rebound.operationsReady).not.toBe(true);
    await expect(f.status(rebound, id)).rejects.toThrow();
  });

it("reconciles a durable Claude end marker before granting local rebind", async () => {
  const home = await mkdtemp(join(tmpdir(), "kom-rebind-ended-")); cleanup.push(() => rm(home, { recursive: true, force: true }));
  const f = await fixture(join(home, "state.db")); const original = await claude(f, 1); const id = randomUUID();
  await f.submit(original.peer, id); const other = await f.shim("other", 789);
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const sending = f.submit(other); await entered.promise; drainOnCleanup(release, sending);
  const owner = JSON.stringify([321, "birth"]);
  const directory = join(home, "contexts", `${createHash("sha256").update(`claude-active:${owner}`).digest("hex")}.json.d`);
  await mkdir(directory, { recursive: true }); await writeFile(join(directory, "1.ended"), "");
  const rebound = f.core.peer();
  await expect(f.core.request(rebound, "ipc.hello", { client: "shim", vendor: "claude-code", vendor_session_id: "conversation-a",
    pid: 322, ppid: 321, owner_generation: 1, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION })).rejects.toMatchObject({ code: -32020 });
  expect(f.core.registry.get(original.peer.key ?? "")?.goneReason).toBe("session-end");
  expect(rebound.operationsReady).not.toBe(true);
  await expect(f.status(rebound, id)).rejects.toMatchObject({ code: -32020 });
  release.resolve(); await sending;
});

it.each(["register", "reincarnate", "update"] as const)("still awaits an owner's pending %s before completing Claude hello", async op => {
  const f = await fixture(); const original = await claude(f, 1);
  const record = f.core.registry.get(original.peer.key ?? ""); if (!record) throw new Error("missing owner");
  const registration = Session.omit({ id: true, incarnation: true }).parse(record.session);
  const session = op === "register" ? registration : op === "update" ? { id: record.session.id, wake: "on" } : record.session;
  const params = Methods["session.upsert"].parse({ op, session, ...(op === "update" ? {} : { reg_id: randomUUID() }) });
  f.core.registry.enqueue(record.key, "session.upsert", params, 100);
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "session.upsert") { entered.resolve(); await release.promise; } });
  const rebound = f.core.peer(); let ready = false;
  const hello = f.core.request(rebound, "ipc.hello", { client: "shim", vendor: "claude-code", vendor_session_id: "conversation-a",
    pid: 322, ppid: 321, owner_generation: 1, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION }).then(value => { ready = true; return value; });
  drainOnCleanup(release, hello);
  await Promise.race([entered.promise, hello.then(() => { throw new Error("hello completed before lifecycle response barrier"); })]);
  expect(ready).toBe(false); expect(rebound.operationsReady).not.toBe(true);
  release.resolve(); expect(await hello).toMatchObject({ bound: true });
});


it("serves fresh Claude hello and retained lookup over Unix IPC without releasing unrelated hub work", async () => {
  const home = await mkdtemp(join(tmpdir(), "kom-rebind-ipc-"));
  cleanup.push(() => rm(home, { recursive: true, force: true }));
  const f = await fixture(); const original = await claude(f, 1); const id = randomUUID();
  await f.submit(original.peer, id); const retained = await f.status(original.peer, id);
  const other = await f.shim("ipc-unrelated", 789);
  const entered = deferred(), release = deferred();
  f.after(async method => { if (method === "message.send") { entered.resolve(); await release.promise; } });
  const sending = f.submit(other); drainOnCleanup(release, sending); await entered.promise;
  const queued = f.core.registry.outbox(); const calls = f.calls.length;
  const endpoint = join(home, "agentd.sock");
  const ipc = await startIpc({ path: endpoint, peer: () => f.core.peer(),
    disconnect: peer => f.core.disconnect(peer), request: (peer, method, params) => f.core.request(peer, method, params) });
  cleanup.push(ipc.close);
  const socket = connect(endpoint); cleanup.push(async () => { socket.destroy(); });
  await once(socket, "connect");
  const lines = createInterface({ input: socket }); cleanup.push(async () => { lines.close(); });
  const Reply = z.object({ jsonrpc: z.literal("2.0"), id: z.number(), result: z.unknown().optional(), error: z.unknown().optional() });
  const request = (requestId: number, method: string, params: unknown) => new Promise<z.infer<typeof Reply>>((resolve, reject) => {
    const finish = () => { clearTimeout(timer); lines.off("line", receive); socket.off("error", fail); };
    const fail = (error: Error) => { finish(); reject(error); };
    const receive = (line: string) => {
      finish();
      try { resolve(Reply.parse(JSON.parse(line) as unknown)); } catch (error) { reject(error); }
    };
    // A transport deadlock guard, not a latency target: the hub barrier stays held until both replies.
    const timer = setTimeout(() => fail(new Error("local IPC response waited for unrelated hub work")), 1_000);
    lines.once("line", receive); socket.once("error", fail);
    socket.write(JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }) + "\n");
  });
  expect(await request(1, "ipc.hello", { client: "shim", vendor: "claude-code", vendor_session_id: "conversation-a",
    pid: 322, ppid: 321, owner_generation: 1, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION }))
    .toMatchObject({ id: 1, result: { bound: true } });
  const reply = await request(2, "operation.status", { operation_id: id });
  expect(reply.error).toBeUndefined(); expect(reply.id).toBe(2);
  expect(OperationStatus.parse(reply.result)).toEqual(retained);
  expect(f.core.registry.outbox()).toEqual(queued); expect(f.calls).toHaveLength(calls);
  release.resolve(); await sending;
});

it("waits for an owner lifecycle write introduced during the local rebind probe", async () => {
  const f = await fixture(); const original = await claude(f, 1);
  const entered = deferred(), release = deferred(); let probes = 0;
  f.beforeProbe(async () => {
    if (++probes !== 2) return;
    const record = f.core.registry.get(original.peer.key ?? ""); if (!record) throw new Error("missing owner");
    const params = Methods["session.upsert"].parse({ op: "update", session: { id: record.session.id, wake: "on" } });
    f.core.registry.enqueue(record.key, "session.upsert", params, 100);
  });
  f.after(async method => { if (method === "session.upsert") { entered.resolve(); await release.promise; } });
  const rebound = f.core.peer(); let ready = false;
  const hello = f.core.request(rebound, "ipc.hello", { client: "shim", vendor: "claude-code", vendor_session_id: "conversation-a",
    pid: 322, ppid: 321, owner_generation: 1, runtime_contract: 4, cwd: "/repo", protocol_version: PROTOCOL_VERSION })
    .then(value => { ready = true; return value; });
  drainOnCleanup(release, hello);
  await Promise.race([entered.promise, hello.then(() => { throw new Error("hello skipped concurrent lifecycle synchronization"); })]);
  expect(ready).toBe(false); expect(rebound.operationsReady).not.toBe(true);
  release.resolve(); expect(await hello).toMatchObject({ bound: true });
});
