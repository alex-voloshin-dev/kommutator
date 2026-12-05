import { afterEach, beforeEach, expect, it } from "vitest";
import { Methods, RegisteredSession, Results, SHARED_SOURCE_FEATURE } from "@kommutator/protocol";
import { Results as LegacyResults } from "./fixtures/legacy-protocol/results.js";
import { canDeliver } from "../src/context.js";
import { createConformanceHarness } from "../src/testing.js";

// Legacy fixture files are exact copies from c794b72, not reconstructed schemas.
let hub: ReturnType<typeof createConformanceHarness>;
let peer: ReturnType<typeof hub.connect>;
let key = 0;
beforeEach(() => { hub = createConformanceHarness(); peer = hub.connect("desktop"); key = 0; });
afterEach(() => hub.close());
function negotiate(enabled = true) {
  return peer.request("hello", { host: "desktop", agentd_version: "test", protocol_version: 1,
    capabilities: enabled ? [SHARED_SOURCE_FEATURE] : [] });
}
function input() {
  return { op: "register", reg_id: `shared-registration-${++key}`, session: {
    host: "desktop", name: "shared-desktop", vendor: "other", identity_scope: "shared-source",
    source_kind: "claude-desktop", project_key: "one", wake: "off", capability: "none",
  } };
}
function shared() {
  negotiate();
  return Results["session.shared.upsert"].parse(peer.request("session.shared.upsert", input())).session;
}
function ordinary(connection = peer) {
  return Results["session.upsert"].parse(connection.request("session.upsert", {
    op: "register", reg_id: `ordinary-registration-${++key}`,
    session: { host: connection === peer ? "desktop" : "other", name: "cli", vendor: "other", project_key: "one" },
  })).session;
}

it("requires negotiation without activating local IPC or changing ordinary traffic", () => {
  expect(() => peer.request("session.shared.upsert", input())).toThrow("shared-hub-incompatible");
  const cli = ordinary();
  expect(cli.identity_scope).toBe("session");
  expect(negotiate()).toMatchObject({ capabilities: expect.arrayContaining([SHARED_SOURCE_FEATURE]) });
  expect(Methods["ipc.hello"].safeParse({ client: "shared-source", pid: 1, protocol_version: 1 }).success).toBe(false);
  expect(Methods["ipc.hello"].safeParse({ client: "shim", pid: 1, protocol_version: 1, identity_scope: "shared-source" }).success).toBe(false);
  const source = shared();
  negotiate(false);
  expect(() => peer.request("session.heartbeat", { session_id: source.id, state: "idle" })).toThrow("shared-hub-incompatible");
  peer = hub.connect("desktop");
  expect(() => peer.request("session.list", { session_id: source.id })).toThrow("shared-hub-incompatible");
});

it.each([
  { name: "shared-" }, { name: "ordinary" }, { vendor: "claude-code" }, { source_kind: "other" },
  { identity_scope: "session" }, { cwd: "/tmp" }, { vendor_session_id: "conversation" },
  { wake: "on" }, { capability: "native" }, { project_key: "" }, { project_key: " one" },
  { project_key: "one\n" }, { project_key: "x".repeat(113) }, { id: "caller-id" }, { incarnation: 2 },
])("rejects invalid shared registration %j without a row", patch => {
  negotiate(); const request = input(); Object.assign(request.session, patch);
  expect(() => peer.request("session.shared.upsert", request)).toThrow();
  expect(hub.db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 0 });
});

it("preserves immutable identity, prefix allocation and replay snapshots across lifecycle", () => {
  negotiate(); const request = input();
  const initial = Results["session.shared.upsert"].parse(peer.request("session.shared.upsert", request));
  const source = initial.session;
  expect(shared().name).toBe("shared-desktop-2");
  peer.request("session.shared.upsert", { op: "update", session: { id: source.id, name: "shared-renamed", role: "reviewer" } });
  expect(peer.request("session.shared.upsert", { ...request, session: { ...request.session, project_key: "changed" } }))
    .toEqual({ ...initial, replayed: true });
  for (const patch of [{ name: "plain" }, { identity_scope: "session" }, { source_kind: "claude-desktop" }, { project_key: "two" }, { wake: "on" }, { capability: "hook" }]) {
    expect(() => peer.request("session.shared.upsert", { op: "update", session: { id: source.id, ...patch } })).toThrow();
  }
  peer.request("session.gone", { session_id: source.id, incarnation: 0 });
  const reincarnate = { op: "reincarnate", reg_id: "shared-reincarnate", session: {
    id: source.id, host: source.host, identity_scope: source.identity_scope, source_kind: source.source_kind,
  } };
  expect(peer.request("session.shared.upsert", reincarnate)).toMatchObject({ session: { incarnation: 1, name: "shared-renamed", project_key: "one" }, replayed: false });
  expect(peer.request("session.shared.upsert", reincarnate)).toMatchObject({ session: { incarnation: 1 }, replayed: true });
  expect(() => hub.db.prepare("UPDATE sessions SET identity_scope = 'session', source_kind = NULL WHERE id = ?").run(source.id)).toThrow();
  expect(() => hub.db.prepare("UPDATE sessions SET project_key = 'two' WHERE id = ?").run(source.id)).toThrow();
});

it("rejects generic adoption and cross-branch replay even when identity fields would be stripped", () => {
  negotiate(); const request = input();
  const source = Results["session.shared.upsert"].parse(peer.request("session.shared.upsert", request)).session;
  const cli = ordinary();
  expect(() => peer.request("session.upsert", request)).toThrow();
  expect(() => peer.request("session.upsert", { op: "update", session: { id: source.id } })).toThrow("scope mismatch");
  expect(() => peer.request("session.upsert", { op: "reincarnate", reg_id: "generic-adoption", session: { ...source } })).toThrow();
  const { identity_scope: _scope, source_kind: _kind, ...unlabeled } = source;
  expect(() => peer.request("session.upsert", { op: "reincarnate", reg_id: "generic-adoption", session: unlabeled })).toThrow("scope mismatch");
  expect(() => peer.request("session.upsert", { op: "register", reg_id: request.reg_id, session: { host: "desktop", name: "plain", vendor: "other" } })).toThrow("scope mismatch");
  expect(() => peer.request("session.shared.upsert", { ...input(), reg_id: "ordinary-registration-2" })).toThrow("scope mismatch");
  expect(() => peer.request("session.shared.upsert", { op: "reincarnate", reg_id: "shared-adoption", session: { id: cli.id, host: "desktop", identity_scope: "shared-source", source_kind: "claude-desktop" } })).toThrow("scope mismatch");
  const other = hub.connect("other");
  other.request("hello", { host: "other", agentd_version: "test", protocol_version: 1, capabilities: [SHARED_SOURCE_FEATURE] });
  expect(() => other.request("session.shared.upsert", { ...request, session: { ...request.session, host: "other" } })).toThrow("does not belong");
  expect(RegisteredSession.safeParse({ ...source, source_kind: "unknown" }).success).toBe(false);
  expect(RegisteredSession.safeParse({ ...source, handle: "ordinary@desktop" }).success).toBe(false);
});

it("allows legacy listing/addressing and ordinary reads of shared senders, with common receipts and replay", () => {
  const source = shared(); const cli = ordinary();
  const sharedSend = { session_id: source.id, idempotency_key: "source-message", message: { from: "spoof", to: [cli.handle], body: "shared sender" } };
  const sent = Results["message.send"].parse(peer.request("message.send", sharedSend));
  expect(peer.request("message.send", sharedSend)).toEqual({ ...sent, replayed: true });
  negotiate(false);
  const listed = LegacyResults["session.list"].parse(peer.request("session.list", { session_id: cli.id }));
  expect(listed.sessions.find(s => s.id === source.id)).toMatchObject({ handle: source.handle, vendor: "other" });
  expect(peer.request("message.read", { session_id: cli.id, id: sent.id })).toMatchObject({ message: { from: source.handle }, state: "read" });
  const incoming = Results["message.send"].parse(peer.request("message.send", { session_id: cli.id, idempotency_key: "ordinary-message", message: { from: "", to: [source.handle], body: "read together" } }));
  expect(peer.deliveries.filter(d => d.session_id === source.id)).toHaveLength(0);
  expect(hub.db.prepare("SELECT state, wake FROM deliveries WHERE session_id = ? AND message_id = ?").get(source.id, incoming.id)).toEqual({ state: "unread", wake: 0 });
  expect(() => peer.request("deliveries.resync", { acked: { [cli.id]: 0, [source.id]: 0 } })).toThrow("shared-hub-incompatible");
  negotiate();
  peer.request("deliveries.resync", { acked: { [source.id]: 0 } });
  expect(peer.deliveries.filter(d => d.session_id === source.id)).toHaveLength(1);
  expect(peer.request("message.read", { session_id: source.id, id: incoming.id })).toMatchObject({ state: "read" });
  expect(peer.request("receipt.mark", { session_id: source.id, ids: [incoming.id], state: "read" })).toMatchObject({ counts: { already_read: 1 } });
});

it("gates every shared owner method without disrupting ordinary sessions", () => {
  const source = shared(); const cli = ordinary(); negotiate(false);
  const calls: Array<[string, Record<string, unknown>]> = [
    ["session.heartbeat", { state: "active" }], ["session.gone", { incarnation: 0 }], ["session.list", {}],
    ["message.send", { idempotency_key: "gated-message", message: { from: "", to: [cli.handle], body: "no" } }],
    ["inbox.list", {}], ["message.read", { id: "missing" }], ["receipt.mark", { ids: ["missing"], state: "read" }],
    ["watch.poll", { topic: "global" }], ["topic.join", { name: "new-topic" }], ["topic.leave", { name: "new-topic" }],
    ["topic.list", {}], ["board.get", { topic: "global" }], ["board.history", { topic: "global", key: "decision" }],
    ["board.put", { topic: "global", key: "decision", body: "no", op_id: "gated-board" }],
    ["deliveries.resync.page", { after: 0 }],
  ];
  for (const [method, params] of calls) expect(() => peer.request(method, { session_id: source.id, ...params }), method).toThrow("shared-hub-incompatible");
  expect(peer.request("inbox.list", { session_id: cli.id })).toMatchObject({ headers: [] });
});

it("preserves project membership and board CAS for negotiated shared owners", () => {
  const source = shared();
  const put = { session_id: source.id, topic: "project:one", key: "decision", body: "first", op_id: "shared-board-first" };
  const first = peer.request("board.put", put);
  expect(first).toMatchObject({ entry: { version: 1, author: source.handle } });
  expect(peer.request("board.put", put)).toMatchObject({ replayed: true });
  expect(() => peer.request("board.put", { ...put, op_id: "shared-board-next", body: "second" })).toThrow();
  expect(peer.request("board.put", { ...put, op_id: "shared-board-next", body: "second", if_version: 1 })).toMatchObject({ entry: { version: 2 } });
  expect(() => peer.request("board.get", { session_id: source.id, topic: "project:two" })).toThrow();
});

it("fails notification eligibility closed for unbound peers, missing rows and wrong owners", () => {
  const source = shared(); const cli = ordinary();
  expect(canDeliver(hub.runtime.context, {}, "missing")).toBe(false);
  expect(canDeliver(hub.runtime.context, {}, cli.id)).toBe(false);
  expect(canDeliver(hub.runtime.context, { host: "desktop" }, "missing")).toBe(false);
  expect(canDeliver(hub.runtime.context, { host: "other", sharedSource: true }, source.id)).toBe(false);
  expect(canDeliver(hub.runtime.context, { host: "desktop" }, source.id)).toBe(false);
  expect(canDeliver(hub.runtime.context, { host: "desktop", sharedSource: true }, source.id)).toBe(true);
  expect(canDeliver(hub.runtime.context, { host: "desktop" }, cli.id)).toBe(true);
});

it("preserves independent receipts and ordinary notifications for mixed recipients across renegotiation", () => {
  const source = shared(); const cli = ordinary();
  const senderPeer = hub.connect("other"); const sender = ordinary(senderPeer);
  negotiate(false);
  const request = { session_id: sender.id, idempotency_key: "mixed-recipients", message: {
    from: "", to: [source.handle, cli.handle], body: "shared and ordinary recipients",
  } };
  const sent = Results["message.send"].parse(senderPeer.request("message.send", request));
  expect(peer.deliveries.map(delivery => delivery.session_id)).toEqual([cli.id]);
  const states = () => hub.db.prepare("SELECT session_id, state FROM deliveries WHERE message_id = ? ORDER BY session_id").all(sent.id);
  expect(states()).toEqual([source.id, cli.id].sort().map(session_id => ({ session_id, state: "unread" })));
  negotiate();
  peer.request("deliveries.resync", { acked: { [source.id]: 0 } });
  expect(peer.deliveries.map(delivery => delivery.session_id)).toEqual([cli.id, source.id]);
  // Notification and resync are not receipt evidence; explicit read affects only its owner.
  expect(states().every(row => row.state === "unread")).toBe(true);
  peer.request("message.read", { session_id: source.id, id: sent.id });
  expect(states()).toEqual([source.id, cli.id].sort().map(session_id => ({ session_id, state: session_id === source.id ? "read" : "unread" })));
  expect(senderPeer.request("message.send", request)).toEqual({
    id: sent.id, replayed: true, deliveries: { [source.id]: "read", [cli.id]: "unread" },
  });
  expect(peer.deliveries).toHaveLength(2);
  expect(states()).toHaveLength(2);
});
