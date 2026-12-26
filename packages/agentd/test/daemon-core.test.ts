import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { createConformanceHarness, RemoteRpcError } from "@kommutator/hub/testing";
import { PROTOCOL_VERSION, Results, RegisteredSession, Methods } from "@kommutator/protocol";
import { DaemonCore, type CoreOptions, type IpcPeer } from "../src/core.js";
import { OfflineError, RpcError } from "../src/errors.js";
import type { HubTransport } from "../src/hub-link.js";
import { claudeAdapter } from "../src/adapters/claude.js";
import type { Adapter } from "../src/adapters/types.js";
import type { Clock } from "../src/wake.js";

const config = { host: "mac", hub: "http://127.0.0.1:8787", key: "test-key-with-16-characters" };
const Identity = z.object({ session: RegisteredSession, topics: z.array(z.object({ name: z.string(), kind: z.string() })) });
const HelloReply = z.object({ bound: z.boolean(), pending: z.boolean().optional(), session: RegisteredSession.optional() });
const PollReply = z.object({ headers: z.array(z.object({ id: z.string() })), block: z.boolean() });

class ManualClock implements Clock {
  time = 0;
  next = 0;
  timers = new Map<number, { at: number; callback: () => void }>();
  now() { return this.time; }
  setTimeout(callback: () => void, ms: number) { const id = ++this.next; this.timers.set(id, { at: this.time + ms, callback }); return id; }
  clearTimeout(timer: unknown) { if (typeof timer === "number") this.timers.delete(timer); }
  async advance(ms: number) {
    this.time += ms;
    for (;;) {
      const due = [...this.timers].filter(([, timer]) => timer.at <= this.time);
      if (!due.length) break;
      for (const [id, timer] of due) { this.timers.delete(id); timer.callback(); }
      for (let i = 0; i < 30; i++) await Promise.resolve();
    }
  }
}

class FakeTransport implements HubTransport {
  connected = false;
  capabilities: string[] = [];
  peer: ReturnType<ReturnType<typeof createConformanceHarness>["connect"]> | undefined;
  onConnect: (() => Promise<void>) | undefined;
  notify: ((method: string, params: unknown) => void) | undefined;
  ready: Promise<void> = Promise.resolve();
  calls: Array<{ method: string; params: unknown }> = [];
  loseAck: string | undefined;
  dropDeliver = false;
  afterRequest: ((method: string) => Promise<void>) | undefined;
  constructor(readonly hub: ReturnType<typeof createConformanceHarness>) {}
  start(onConnect: () => Promise<void>, notify: (method: string, params: unknown) => void) { this.onConnect = onConnect; this.notify = notify; }
  async reconnect() {
    this.peer = this.hub.connect(config.host);
    this.connected = true;
    this.ready = this.onConnect?.() ?? Promise.resolve();
    await this.ready;
  }
  async request(method: string, params: unknown): Promise<unknown> {
    if (!this.connected || !this.peer) throw new OfflineError();
    this.calls.push({ method, params });
    let result: unknown;
    try { result = this.peer.request(method, params); }
    catch (error) { if (error instanceof RemoteRpcError) throw new RpcError(error.code, error.message); throw error; }
    const deliveries = this.peer.deliveries.splice(0);
    if (!this.dropDeliver) for (const delivery of deliveries) this.notify?.("deliver", delivery);
    if (this.loseAck === method) { this.loseAck = undefined; this.disconnect(); throw new OfflineError("lost ACK"); }
    await this.afterRequest?.(method);
    return result;
  }
  disconnect() { this.connected = false; this.peer?.disconnect(); }
  async close() { this.disconnect(); }
}
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

async function fixture(options: { online?: boolean; dbPath?: string; clock?: ManualClock; hub?: ReturnType<typeof createConformanceHarness>; birth?: (pid: number) => Promise<string | undefined>; alive?: boolean; exists?: (pid: number) => boolean | undefined; ended?: NonNullable<Adapter["isEnded"]>; project?: string; projectContexts?: CoreOptions["projectContexts"] } = {}) {
  const hub = options.hub ?? createConformanceHarness();
  if (!options.hub) cleanup.push(async () => hub.close());
  const transport = new FakeTransport(hub);
  const clock = options.clock ?? new ManualClock();
  const attempts: Array<{ id: string | undefined; at: number }> = [];
  const adapter: Adapter = { vendor: "claude-code", capability: "native", isAlive: async () => true, ...(options.ended ? { isEnded: options.ended } : {}), deliver: async (_record, message, wake) => {
    if (wake) attempts.push({ id: message.id, at: clock.time });
    return wake ? { outcome: "written" } : { outcome: "inbox" };
  } };
  const core = new DaemonCore({ ...(options.project ? { project: options.project } : {}), ...(options.projectContexts ? { projectContexts: options.projectContexts } : {}), config, dbPath: options.dbPath ?? ":memory:", transport, clock, adapters: [adapter], processStart: options.birth ?? (async () => "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"), ...(options.exists ? { processExists: options.exists } : {}), ...(options.alive === undefined ? { isAlive: async () => true } : {} ) });
  let closed = false;
  const close = async () => { if (!closed) { closed = true; await core.close(); } };
  cleanup.push(close);
  await core.start();
  if (options.online !== false) await transport.reconnect();
  return { core, transport, hub, clock, attempts, adapter, close };
}
async function hook(core: DaemonCore, id: string, extra: Record<string, unknown> = {}) {
  const peer = core.peer();
  const result = HelloReply.parse(await core.request(peer, "ipc.hello", { client: "hook", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: 1000, ppid: 55, vendor: "claude-code", vendor_session_id: id, cwd: "/repo", endpoint: "/tmp/fake.sock", permission_mode: "default", ...extra }));
  return { peer, session: result.session };
}
async function shim(core: DaemonCore, id?: string) {
  const peer = core.peer();
  await core.request(peer, "ipc.hello", { client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: 3000, ppid: 55, vendor: "claude-code", cwd: "/repo", ...(id ? { vendor_session_id: id } : {}) });
  return peer;
}
async function cli(core: DaemonCore) {
  const peer = core.peer();
  await core.request(peer, "ipc.hello", { client: "cli", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: 4000, cwd: "/repo" });
  return peer;
}
async function send(core: DaemonCore, peer: IpcPeer, to: string, body = "message") {
  return Results["send.local"].parse(await core.request(peer, "message.send", { message: { to: [to], body } }));
}

describe("daemon identity and IPC authorization", () => {
  it("rejects first and refreshed conflicting explicit Claude contexts before lifecycle mutation", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "kom-context-explicit-"));
    cleanup.push(() => rm(cwd, { recursive: true, force: true }));
    const git = promisify(execFile);
    await git("git", ["-C", cwd, "init", "--quiet"]);
    await git("git", ["-C", cwd, "remote", "add", "origin", "https://github.com/example/context.git"]);
    const project = "github.com/example/context";
    const { core, transport } = await fixture({ project });
    await expect(hook(core, "explicit", { cwd, project_key: "stale" })).rejects.toThrow("remove or correct stale KOM_PROJECT");
    expect(core.registry.all()).toHaveLength(0);
    expect(transport.calls.filter(call => call.method === "session.upsert")).toHaveLength(0);
    const first = await hook(core, "explicit", { cwd, project_key: project, owner_generation: 1 });
    expect((await hook(core, "explicit", { cwd, project_key: project, owner_generation: 1 })).session?.id).toBe(first.session?.id);
    expect((await hook(core, "explicit", { cwd, owner_generation: 1 })).session?.id).toBe(first.session?.id);
    const before = core.registry.all();
    const calls = transport.calls.length;
    await expect(hook(core, "other-conversation", { cwd, project_key: "stale", owner_generation: 2 })).rejects.toThrow("Conflicting project context");
    await expect(hook(core, "explicit", { cwd: "/changed", owner_generation: 2 })).rejects.toThrow("cwd changed");
    expect(core.registry.all()).toEqual(before);
    expect(transport.calls).toHaveLength(calls);
    const staleDaemon = await fixture({ project: "stale" });
    await expect(hook(staleDaemon.core, "explicit", { cwd, project_key: project })).rejects.toThrow("Conflicting project context");
    expect(staleDaemon.core.registry.all()).toHaveLength(0);
  });

  it("retains legacy persisted Claude and Codex contexts after restart while selecting new seats and preserving real board history", async () => {
    const home = await mkdtemp(join(tmpdir(), "kom-context-board-"));
    cleanup.push(() => rm(home, { recursive: true, force: true }));
    const cwd = join(home, "checkout");
    await promisify(execFile)("git", ["init", "--quiet", cwd]);
    const dbPath = join(home, "state.db");
    const first = await fixture({ dbPath });
    const legacy = await hook(first.core, "legacy", { cwd, project_key: "legacy", ppid: 71 });
    const old = await hook(first.core, "old", { cwd, project_key: "other", ppid: 72 });
    const codexHello = { client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, vendor: "codex", vendor_session_id: "root", pid: 80, cwd };
    const oldCodex = HelloReply.parse(await first.core.request(first.core.peer(), "ipc.hello", codexHello));
    const topic = "project:legacy";
    await first.core.request(legacy.peer, "board.put", { topic, key: "handoff/marketing", body: "legacy one" });
    await first.core.request(legacy.peer, "board.put", { topic, key: "handoff/marketing", body: "legacy two", if_version: 1 });
    const board = await first.core.request(legacy.peer, "board.get", { topic });
    const history = await first.core.request(legacy.peer, "board.history", { topic, key: "handoff/marketing" });
    const canonicalKey = "github.com/example/context";
    const canonicalTopic = `project:${canonicalKey}`;
    const canonical = await hook(first.core, "canonical", { cwd, project_key: canonicalKey, ppid: 78 });
    await first.core.request(canonical.peer, "board.put", { topic: canonicalTopic, key: "handoff/marketing", body: "canonical independent handoff" });
    const canonicalBoard = await first.core.request(canonical.peer, "board.get", { topic: canonicalTopic });
    const canonicalHistory = await first.core.request(canonical.peer, "board.history", { topic: canonicalTopic, key: "handoff/marketing" });
    expect(canonicalHistory).not.toEqual(history);
    await first.close();
    await promisify(execFile)("git", ["-C", cwd, "remote", "add", "origin", "https://github.com/example/context.git"]);
    const selection = { cwd, remote: "github.com/example/context", project_key: "legacy" };
    const recovered = await fixture({ dbPath, hub: first.hub, projectContexts: [selection] });
    const retained = await hook(recovered.core, "old", { cwd, ppid: 72 });
    expect(retained.session?.id).toBe(old.session?.id);
    expect(retained.session?.project_key).toBe("other");
    await expect(recovered.core.request(retained.peer, "board.get", { topic })).rejects.toThrow();
    const reloadedCodex = HelloReply.parse(await recovered.core.request(recovered.core.peer(), "ipc.hello", { ...codexHello, pid: 81 }));
    expect(reloadedCodex.session?.id).toBe(oldCodex.session?.id);
    expect(reloadedCodex.session?.project_key).toBe(oldCodex.session?.project_key);
    const fresh = await hook(recovered.core, "new", { cwd, ppid: 73 });
    expect(fresh.session?.project_key).toBe("legacy");
    expect(await recovered.core.request(fresh.peer, "board.get", { topic })).toEqual(board);
    expect(await recovered.core.request(fresh.peer, "board.history", { topic, key: "handoff/marketing" })).toEqual(history);
    await expect(recovered.core.request(fresh.peer, "board.put", { topic, key: "handoff/marketing", body: "stale", if_version: 1 })).rejects.toThrow();
    await expect(recovered.core.request(retained.peer, "topic.join", { name: topic })).rejects.toThrow();
    // A newly named conversation in one OS owner selects normally; returning to A keeps A's context.
    const a = await hook(recovered.core, "old", { cwd, ppid: 72, owner_generation: 1 });
    const b = await hook(recovered.core, "new-conversation", { cwd, ppid: 72, owner_generation: 2 });
    expect(b.session?.project_key).toBe("legacy");
    const resumedA = await hook(recovered.core, "old", { cwd, ppid: 72, owner_generation: 3 });
    expect(resumedA.session?.id).toBe(a.session?.id);
    expect(resumedA.session?.project_key).toBe("other");
    await expect(hook(recovered.core, "new-conversation", { cwd, ppid: 72, owner_generation: 2 })).rejects.toThrow("stale or conflicting");
    const newCodex = HelloReply.parse(await recovered.core.request(recovered.core.peer(), "ipc.hello", { ...codexHello, vendor_session_id: "independent", pid: 82 }));
    expect(newCodex.session?.project_key).toBe("legacy");
    expect(newCodex.session?.id).not.toBe(oldCodex.session?.id);
    await expect(recovered.core.request(recovered.core.peer(), "ipc.hello", { ...codexHello, vendor_session_id: "conflict", project_key: "wrong", pid: 83 })).rejects.toThrow("Conflicting project context");
    await promisify(execFile)("git", ["-C", cwd, "remote", "set-url", "origin", "https://github.com/example/changed.git"]);
    expect((await hook(recovered.core, "new", { cwd, ppid: 73 })).session?.id).toBe(fresh.session?.id);
    await expect(hook(recovered.core, "unverified-new", { cwd, ppid: 74 })).rejects.toThrow("origin unavailable or changed");
    const alias = join(home, "alias");
    await symlink(cwd, alias);
    const aliasOwner = await hook(recovered.core, "alias", { cwd: alias, ppid: 76 });
    expect(aliasOwner.session?.project_key).toBe("github.com/example/changed");
    await expect(recovered.core.request(aliasOwner.peer, "board.get", { topic })).rejects.toThrow();
    await promisify(execFile)("git", ["-C", cwd, "remote", "remove", "origin"]);
    await expect(hook(recovered.core, "missing-origin", { cwd, ppid: 77 })).rejects.toThrow("origin unavailable or changed");
    const sibling = await hook(recovered.core, "sibling", { cwd: home, ppid: 75 });
    expect(sibling.session?.project_key).not.toBe("legacy");
    await expect(recovered.core.request(sibling.peer, "board.get", { topic })).rejects.toThrow();
    expect(await recovered.core.request(fresh.peer, "board.history", { topic, key: "handoff/marketing" })).toEqual(history);
    const retainedCanonical = await hook(recovered.core, "canonical", { cwd, ppid: 78 });
    expect(retainedCanonical.session?.id).toBe(canonical.session?.id);
    expect(await recovered.core.request(retainedCanonical.peer, "board.get", { topic: canonicalTopic })).toEqual(canonicalBoard);
    expect(await recovered.core.request(retainedCanonical.peer, "board.history", { topic: canonicalTopic, key: "handoff/marketing" })).toEqual(canonicalHistory);
    await expect(recovered.core.request(fresh.peer, "board.get", { topic: canonicalTopic })).rejects.toThrow();
    await expect(recovered.core.request(retainedCanonical.peer, "board.get", { topic })).rejects.toThrow();
  });

  it("discovers a newly created Git remote for a fresh owner without rebinding the previous owner", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "kom-new-project-"));
    cleanup.push(async () => rm(cwd, { recursive: true, force: true }));
    const { core } = await fixture();
    const old = await hook(core, "before-git", { cwd });
    expect(old.session?.project_key).not.toBe("github.com/example/new-project");

    const git = promisify(execFile);
    await git("git", ["-C", cwd, "init", "--quiet"], { timeout: 5000 });
    await git("git", ["-C", cwd, "remote", "add", "origin", "https://github.com/example/new-project.git"], { timeout: 5000 });

    const fresh = await hook(core, "after-git", { cwd, ppid: 56 });
    expect(fresh.session?.project_key).toBe("github.com/example/new-project");
    expect(fresh.session?.id).not.toBe(old.session?.id);
    const refreshed = await hook(core, "before-git", { cwd });
    expect(refreshed.session?.id).toBe(old.session?.id);
    expect(refreshed.session?.project_key).toBe(old.session?.project_key);
    const bound = core.peer();
    await core.request(bound, "ipc.hello", { client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: 4,
      pid: 3000, ppid: 55, vendor: "claude-code", vendor_session_id: "before-git", cwd });
    expect(Identity.parse(await core.request(bound, "whoami", {})).session.id).toBe(old.session?.id);
    const previous = Identity.parse(await core.request(old.peer, "whoami", {}));
    expect(previous.session.id).toBe(old.session?.id);
    expect(previous.session.project_key).toBe(old.session?.project_key);
    expect(previous.topics.some(topic => topic.name === "project:github.com/example/new-project")).toBe(false);
  });
  it("keeps socket diagnostics CLI-only and excludes credentials, endpoints and gone sessions", async () => {
    const { core } = await fixture();
    const home = await mkdtemp(join(tmpdir(), "kom-diag-"));
    cleanup.push(async () => rm(home, { recursive: true, force: true }));
    const endpoint = join(home, "live.sock");
    const socket = createServer();
    await new Promise<void>((resolve, reject) => { socket.once("error", reject); socket.listen(endpoint, resolve); });
    cleanup.push(() => new Promise<void>((resolve) => socket.close(() => resolve())));
    const a = await hook(core, "a", { endpoint, token: "private-vendor-token" });
    const b = await hook(core, "b", { endpoint: join(home, "missing.sock") });
    const notSocket = join(home, "file"); await writeFile(notSocket, "not a socket");
    const c = await hook(core, "c", { endpoint: notSocket });
    const gone = await hook(core, "gone");
    await core.request(gone.peer, "session.gone", {});
    await expect(core.request(core.peer(), "daemon.diagnostics")).rejects.toThrow(/ipc.hello/);
    await expect(core.request(a.peer, "daemon.diagnostics")).rejects.toThrow(/CLI/);
    await expect(core.request(await shim(core, "a"), "daemon.diagnostics")).rejects.toThrow(/CLI/);
    const result = await core.request(await cli(core), "daemon.diagnostics");
    expect(result).toEqual({ codex_sessions: [], claude_sessions: [
      { id: a.session?.id, endpoint_configured: true, socket_present: true },
      { id: b.session?.id, endpoint_configured: true, socket_present: false },
      { id: c.session?.id, endpoint_configured: true, socket_present: false },
    ] });
    expect(JSON.stringify(result)).not.toContain(home);
    expect(JSON.stringify(core.status())).not.toContain(endpoint);
    expect(JSON.stringify(core.status())).not.toContain("private-vendor-token");
  });

  it("exposes current health separately from the timestamped historical error", async () => {
    const { core, transport, clock } = await fixture();
    expect(core.status()).toMatchObject({ daemon: { running: true }, health: { state: "healthy" } });
    clock.time = 123;
    core.report("hub WebSocket connection failed");
    transport.disconnect();
    expect(core.status()).toMatchObject({ health: { state: "degraded" }, last_error: "hub WebSocket connection failed", last_error_at: 123 });
    await transport.reconnect();
    expect(core.status()).toMatchObject({ health: { state: "healthy" }, last_error_at: 123 });
  });
  it("binds same-cwd shims by exact vendor id and refuses an ambiguous or unknown id", async () => {
    const { core } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    const sa = await shim(core, "a");
    const sb = await shim(core, "b");
    expect(Identity.parse(await core.request(sa, "whoami")).session.id).toBe(a.session?.id);
    expect(Identity.parse(await core.request(sb, "whoami")).session.id).toBe(b.session?.id);
    expect(a.session?.id).not.toBe(b.session?.id);
    await expect(core.request(await shim(core), "whoami")).rejects.toThrow(/ambiguous/);
    await expect(core.request(await shim(core, "unknown"), "whoami")).rejects.toThrow(/waiting for its hook/);
  });
  it("separates simultaneous owners of one Claude conversation and pins their private traffic", async () => {
    const { core } = await fixture();
    const [a, b] = await Promise.all([hook(core, "resumed", { ppid: 55 }), hook(core, "resumed", { ppid: 66 })]);
    const connectOwner = async (ppid: number) => {
      const peer = core.peer();
      await core.request(peer, "ipc.hello", { client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: ppid + 1000, ppid, vendor: "claude-code", vendor_session_id: "resumed", cwd: "/repo" });
      return peer;
    };
    const sa = await connectOwner(55), sb = await connectOwner(66);
    const first = Identity.parse(await core.request(sa, "whoami")).session;
    const second = Identity.parse(await core.request(sb, "whoami")).session;
    expect(first.id).not.toBe(second.id);
    expect(first.handle).not.toBe(second.handle);
    expect(first.vendor_session_id).toBe(second.vendor_session_id);
    await core.request(sa, "session.upsert", { op: "update", session: { status_line: "first owner" } });
    await core.request(sb, "session.upsert", { op: "update", session: { status_line: "second owner" } });
    expect(Identity.parse(await core.request(sa, "whoami")).session.status_line).toBe("first owner");
    expect(Identity.parse(await core.request(sb, "whoami")).session.status_line).toBe("second owner");
    await send(core, sa, second.handle, "only second may read");
    expect(Results["inbox.list"].parse(await core.request(sa, "inbox.list", {})).headers).toHaveLength(0);
    expect(Results["inbox.list"].parse(await core.request(sb, "inbox.list", {})).headers).toHaveLength(1);
    await hook(core, "resumed", { ppid: 55 });
    await hook(core, "resumed", { ppid: 66 });
    expect(Identity.parse(await core.request(sa, "whoami")).session.incarnation).toBe(0);
    expect(Identity.parse(await core.request(sb, "whoami")).session.incarnation).toBe(0);
    await core.request(a.peer, "session.gone");
    await expect(core.request(sa, "whoami")).rejects.toThrow(/ended/);
    expect(Identity.parse(await core.request(sb, "whoami")).session.id).toBe(b.session?.id);
    const stranger = await connectOwner(77);
    await expect(core.request(stranger, "whoami")).rejects.toThrow(/waiting for its hook/);
  });
  it("downgrades an ambiguous duplicate-root native socket and never wakes through it", async () => {
    const { core, clock, attempts } = await fixture();
    const a = await hook(core, "shared-endpoint", { ppid: 55 });
    const b = await hook(core, "shared-endpoint", { ppid: 66 });
    expect(Identity.parse(await core.request(a.peer, "whoami")).session.capability).toBe("hook");
    expect(Identity.parse(await core.request(b.peer, "whoami")).session.capability).toBe("hook");
    if (!b.session?.handle) throw new Error("missing test handle");
    await send(core, a.peer, b.session.handle);
    await clock.advance(10_000);
    expect(attempts).toHaveLength(0);
    expect(Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", {})).headers).toHaveLength(1);
  });
  it("does not treat an unavailable process probe as proof that an owner exited", async () => {
    let unavailable = false;
    const { core } = await fixture({ birth: async pid => unavailable && pid === process.pid ? undefined : "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1" });
    const a = await hook(core, "probe-error", { ppid: process.pid });
    unavailable = true;
    const b = await hook(core, "probe-error", { ppid: process.pid + 1 });
    expect(b.session?.id).not.toBe(a.session?.id);
    expect(core.registry.all()).toHaveLength(2);
  });
  it("does not inherit a dead owner's project when the resumed process changes cwd", async () => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:2";
    const { core } = await fixture({ birth: async () => birth });
    const a = await hook(core, "moved", { cwd: "/old-project" });
    await expect(hook(core, "moved", { cwd: "/other-project" })).rejects.toThrow(/Conflicting project context/);
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:3";
    const b = await hook(core, "moved", { cwd: "/other-project" });
    expect(b.session?.id).not.toBe(a.session?.id);
    expect(b.session?.cwd).toBe("/other-project");
    expect(b.session?.project_key).not.toBe(a.session?.project_key);
  });
  it("does not let a pinned Claude peer follow a reused process generation", async () => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:2";
    const { core } = await fixture({ birth: async () => birth });
    await hook(core, "generation");
    const old = await shim(core, "generation");
    const first = Identity.parse(await core.request(old, "whoami")).session;
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:3";
    const revived = await hook(core, "generation");
    expect(revived.session?.id).toBe(first.id);
    expect(revived.session?.incarnation).toBe(1);
    await expect(core.request(old, "session.upsert", { op: "update", session: { status_line: "stale write" } })).rejects.toThrow(/owner has changed/);
  });
  it.each(["session.upsert", "whoami", "inbox.list", "hook.poll"])("rejects a stale %s after an owner probe races replacement", async method => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4";
    let entered: () => void = () => {};
    const probing = new Promise<void>(resolve => { entered = resolve; });
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    let pause = false;
    const { core } = await fixture({ birth: async () => {
      const observed = birth;
      if (pause) { pause = false; entered(); await held; }
      return observed;
    } });
    await hook(core, "probe-race");
    const peer = await shim(core, "probe-race");
    pause = true;
    const pending = core.request(peer, method, method === "session.upsert" ? { op: "update", session: { status_line: "stale" } } : method === "hook.poll" ? { event: "Stop" } : {});
    const rejected = expect(pending).rejects.toThrow(/owner has changed/);
    await probing;
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:5";
    const successor = await hook(core, "probe-race");
    await core.request(successor.peer, "session.upsert", { op: "update", session: { status_line: "successor" } });
    release();
    await rejected;
    const current = Identity.parse(await core.request(successor.peer, "whoami")).session;
    expect(current.status_line).toBe("successor");
    expect(current.state).toBe("active");
  });
  it("pins an unbound peer's first observed birth across a registration race", async () => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4";
    let entered: () => void = () => {};
    const probing = new Promise<void>(resolve => { entered = resolve; });
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    let pause = false;
    const { core } = await fixture({ birth: async () => {
      const observed = birth;
      if (pause) { pause = false; entered(); await held; }
      return observed;
    } });
    await hook(core, "unbound-race");
    pause = true;
    const pending = shim(core, "unbound-race");
    await probing;
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:5";
    await hook(core, "unbound-race");
    release();
    const old = await pending;
    await expect(core.request(old, "whoami")).rejects.toThrow(/owner has changed/);
  });
  it.each(["whoami", "inbox.list"])("rechecks %s after flush before querying a successor", async method => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4";
    const { core, transport } = await fixture({ birth: async () => birth });
    await hook(core, "flush-race");
    const peer = await shim(core, "flush-race");
    let entered: () => void = () => {};
    const flushing = new Promise<void>(resolve => { entered = resolve; });
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    const flush = core.flush.bind(core);
    let pause = true;
    core.flush = async () => { if (pause) { pause = false; entered(); await held; } await flush(); };
    const pending = core.request(peer, method);
    const rejected = expect(pending).rejects.toThrow(/owner has changed/);
    await flushing;
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:5";
    await hook(core, "flush-race");
    const reads = transport.calls.filter(call => call.method === "topic.list" || call.method === "inbox.list").length;
    release();
    await rejected;
    expect(transport.calls.filter(call => call.method === "topic.list" || call.method === "inbox.list")).toHaveLength(reads);
  });
  it.each(["whoami", "inbox.list", "hook.poll"])("rejects a stale %s result after a transport await", async method => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4";
    const { core, transport } = await fixture({ birth: async () => birth });
    await hook(core, "result-race");
    const peer = await shim(core, "result-race");
    let entered: () => void = () => {};
    const reading = new Promise<void>(resolve => { entered = resolve; });
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    let pause = true;
    transport.afterRequest = async name => {
      if (pause && (name === "topic.list" || name === "inbox.list")) { pause = false; entered(); await held; }
    };
    const pending = core.request(peer, method, method === "hook.poll" ? { event: "Stop" } : {});
    const rejected = expect(pending).rejects.toThrow(/owner has changed/);
    await reading;
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:5";
    const successor = await hook(core, "result-race");
    release();
    await rejected;
    expect(Identity.parse(await core.request(successor.peer, "whoami")).session.state).toBe("active");
  });
  it("does not let a delayed dead-process sweep end its replacement", async () => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4";
    let entered: () => void = () => {};
    const probing = new Promise<void>(resolve => { entered = resolve; });
    let release: () => void = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    let pause = false;
    const { core } = await fixture({ alive: false, birth: async () => {
      if (pause) { pause = false; entered(); await held; return undefined; }
      return birth;
    } });
    await hook(core, "sweep-race");
    pause = true;
    const pending = core.sweep();
    await probing;
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:5";
    const successor = await hook(core, "sweep-race");
    release();
    await pending;
    expect(Identity.parse(await core.request(successor.peer, "whoami")).session.state).toBe("active");
  });
  it("preserves a live hook-only Claude owner through repeated liveness sweeps", async () => {
    const { core, adapter } = await fixture({ alive: false });
    adapter.isAlive = claudeAdapter.isAlive;
    const first = await hook(core, "hook-only", { ppid: process.pid, endpoint: undefined });
    for (let attempt = 0; attempt < 3; attempt++) {
      await core.sweep();
      const repeat = await hook(core, "hook-only", { ppid: process.pid, endpoint: undefined });
      expect(repeat.session?.id).toBe(first.session?.id);
      expect(repeat.session?.incarnation).toBe(0);
      expect(Identity.parse(await core.request(first.peer, "whoami")).session.capability).toBe("hook");
    }
  });
  it("waits for hook registration when the exact shim arrives first", async () => {
    const { core } = await fixture();
    const waiting = await shim(core, "late");
    await expect(core.request(waiting, "whoami")).rejects.toThrow(/waiting for its hook/);
    const a = await hook(core, "late");
    expect(Identity.parse(await core.request(waiting, "whoami")).session.id).toBe(a.session?.id);
    expect(core.registry.all()).toHaveLength(1);
  });
  it("pins a fallback-bound shim after its original session ends instead of claiming another cwd match", async () => {
    const { core } = await fixture();
    const a = await hook(core, "a");
    const bound = await shim(core);
    expect(Identity.parse(await core.request(bound, "whoami")).session.id).toBe(a.session?.id);
    await core.request(a.peer, "session.gone", {});
    await hook(core, "b");
    await expect(core.request(bound, "whoami")).rejects.toThrow(/bound session has ended/);
    expect(bound.key).toBe("claude-code:a");
    core.registry.db.prepare("DELETE FROM sessions WHERE local_key=?").run("claude-code:a");
    await expect(core.request(bound, "session.list", {})).rejects.toThrow(/bound session has ended/);
    expect(bound.key).toBe("claude-code:a");
  });
  it("does not let shim choose session id, human origin, lifecycle or management authority", async () => {
    const { core } = await fixture();
    const { peer, session } = await hook(core, "a");
    await expect(core.request(core.peer(), "status")).rejects.toThrow(/ipc.hello/);
    await expect(core.request(peer, "session.list", { session_id: "another" })).rejects.toThrow(/assigned by agentd/);
    await expect(core.request(peer, "message.send", { message: { to: [session?.handle], body: "x", origin: "human" } })).rejects.toThrow(/human-origin/);
    await expect(core.request(peer, "session.upsert", { op: "reincarnate" })).rejects.toThrow(/lifecycle/);
    await expect(core.request(peer, "daemon.shutdown")).rejects.toThrow(/CLI/);
    await expect(core.request(peer, "session.upsert", { op: "update", session: { capability: "native" } })).rejects.toThrow();
  });
  it("promotes capability when hook supplies verified policy without reincarnating", async () => {
    const { core } = await fixture();
    const a = await hook(core, "a", { permission_mode: "bypassPermissions" });
    expect(a.session?.capability).toBe("hook");
    const b = await hook(core, "a", { inbound_policy: "accept" });
    expect(b.session?.id).toBe(a.session?.id);
    expect(b.session?.incarnation).toBe(0);
    expect(b.session?.capability).toBe("native");
    expect(JSON.stringify(core.status())).not.toContain("fake.sock");
  });
  it("preserves newer hook facts while an earlier registration ACK is in flight", async () => {
    const { core, transport } = await fixture();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let entered: () => void = () => {};
    const inFlight = new Promise<void>((resolve) => { entered = resolve; });
    transport.afterRequest = async (method) => { if (method === "session.upsert") { entered(); await held; } };
    const first = hook(core, "same", { permission_mode: "bypassPermissions", token: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4" });
    await inFlight;
    const second = hook(core, "same", { permission_mode: "bypassPermissions", token: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:5", inbound_policy: "accept" });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    release();
    await Promise.all([first, second]);
    expect(core.registry.all()[0]?.token).toBe("linux-v1:01234567-89ab-cdef-0123-456789abcdef:5");
    expect(core.registry.all()[0]?.session.capability).toBe("native");
  });
  it("clears accepted policy, mode, endpoint and token on revival before applying only current facts", async () => {
    const { core } = await fixture();
    const old = await hook(core, "same", { permission_mode: "bypassPermissions", inbound_policy: "accept", token: "old-launch-token" });
    expect(old.session?.capability).toBe("native");
    await core.request(old.peer, "session.gone", {});
    const peer = core.peer();
    const revived = HelloReply.parse(await core.request(peer, "ipc.hello", {
      client: "hook", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: 1000, ppid: 55,
      vendor: "claude-code", vendor_session_id: "same", cwd: "/repo", owner_generation: 1,
    }));
    const record = core.registry.get("claude-code:same");
    expect(revived.session?.incarnation).toBe(1);
    expect(record?.permissionMode).toBeUndefined();
    expect(record?.inboundPolicy).toBeUndefined();
    expect(record?.endpoint).toBeUndefined();
    expect(record?.token).toBeUndefined();
    expect(record?.session.capability).toBe("hook");
  });
  it("resets launch facts when the observed process birth changes but preserves same-process late observations", async () => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:6";
    const { core } = await fixture({ birth: async () => birth });
    await hook(core, "same", { permission_mode: "bypassPermissions", inbound_policy: "accept", token: "old-launch-token" });
    const late = core.peer();
    await core.request(late, "ipc.hello", { client: "hook", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: 1001, ppid: 55, vendor: "claude-code", vendor_session_id: "same", cwd: "/repo" });
    expect(core.registry.get("claude-code:same")?.inboundPolicy).toBe("accept");
    expect(core.registry.get("claude-code:same")?.token).toBe("old-launch-token");
    expect(core.registry.get("claude-code:same")?.session.incarnation).toBe(0);
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:7";
    const next = await hook(core, "same", { permission_mode: "bypassPermissions" });
    const record = core.registry.get("claude-code:same");
    expect(next.session?.incarnation).toBe(1);
    expect(record?.processStartedAt).toBe("linux-v1:01234567-89ab-cdef-0123-456789abcdef:7");
    expect(record?.permissionMode).toBe("bypassPermissions");
    expect(record?.inboundPolicy).toBeUndefined();
    expect(record?.token).toBeUndefined();
    expect(record?.session.capability).toBe("hook");
  });
});

describe("durable replay and recovery", () => {
  it.each(["on", "off"] as const)("flushes queued wake %s before reincarnation resync caches delivery decisions", async (wake) => {
    const { core, transport, clock, attempts } = await fixture();
    const sender = await hook(core, "sender", { ppid: 77 });
    const recipient = await hook(core, "recipient");
    if (!recipient.session) throw new Error("missing recipient");
    transport.dropDeliver = true;
    const sent = await send(core, sender.peer, "topic:global", "recover with final wake policy");
    if (sent.status !== "sent") throw new Error("send did not commit");
    transport.dropDeliver = false;
    const management = await cli(core);
    await core.request(management, "session.dnd", { session: recipient.session.id, wake: "off" });
    await core.request(recipient.peer, "session.gone", {});
    await core.flush();
    // Keep the host connection but suspend flushing while local recovery and DND
    // changes queue. This models a reconnect backlog without calling synchronize.
    transport.connected = false;
    await hook(core, "recipient", { owner_generation: 1 });
    await core.request(management, "session.dnd", { session: recipient.session.id, wake });
    const before = transport.calls.length;
    transport.connected = true;
    await core.flush();
    const calls = transport.calls.slice(before);
    expect(calls.map(call => call.method)).toEqual(["session.upsert", "session.upsert", "deliveries.resync"]);
    expect(core.registry.pending(recipient.session.id)).toMatchObject([{ message: { id: sent.id }, wake: wake === "on" }]);
    await clock.advance(0);
    expect(attempts.some(attempt => attempt.id === sent.id)).toBe(wake === "on");
  });

  it.each([false, true])("recovers gone topic deliveries on the same connection (resync failure: %s)", async (failResync) => {
    const { core, transport, clock, attempts } = await fixture();
    const sender = await hook(core, "sender", { ppid: 77 });
    const recipient = await hook(core, "recipient");
    if (!recipient.session) throw new Error("missing recipient");
    await core.request(recipient.peer, "session.gone", {});
    const sent = await send(core, sender.peer, "topic:global", "retained while gone");
    if (sent.status !== "sent") throw new Error("send did not commit");
    expect(sent.deliveries[recipient.session.id]).toBe("unread");
    await clock.advance(0);
    expect(attempts.filter(attempt => attempt.id === sent.id)).toHaveLength(0); // No topic self delivery or gone wake.
    expect(core.registry.pending(recipient.session.id)).toEqual([]);
    const connection = transport.peer;
    const originalRequest = transport.request.bind(transport);
    let failed = false;
    transport.request = async (method, params) => {
      if (failResync && !failed && method === "deliveries.resync") {
        failed = true;
        throw new RpcError(-32603, "injected resync failure");
      }
      return originalRequest(method, params);
    };
    const revived = await hook(core, "recipient", { owner_generation: 1 });
    expect(revived.session).toMatchObject({ id: recipient.session.id, incarnation: 1, state: "active" });
    expect(transport.peer).toBe(connection);
    expect(core.registry.outbox()).toEqual([]);
    if (failResync) {
      expect(core.lastError).toContain("delivery resync after reincarnation failed");
      expect(core.registry.pending(recipient.session.id)).toEqual([]);
      await transport.reconnect();
    }
    expect(core.registry.pending(recipient.session.id).map(delivery => delivery.message.id)).toEqual([sent.id]);
    const inbox = Results["inbox.list"].parse(await core.request(revived.peer, "inbox.list", { unread_only: true }));
    expect(inbox.headers).toMatchObject([{ id: sent.id, seq: 1, state: "unread" }]);
    await clock.advance(0);
    expect(attempts.filter(attempt => attempt.id === sent.id)).toHaveLength(1);
    expect(Results["inbox.list"].parse(await core.request(revived.peer, "inbox.list", { unread_only: true })).headers).toHaveLength(1);
  });

  it("replays first-ever offline registrations, send and SessionEnd in dependency order", async () => {
    const { core, transport } = await fixture({ online: false });
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    expect(a.session).toBeUndefined();
    expect(b.session).toBeUndefined();
    const recipient = core.registry.get("claude-code:b");
    if (!recipient) throw new Error("missing provisional recipient");
    const queued = await send(core, a.peer, `${recipient.session.name}@mac`, "offline before registration");
    expect(queued.status).toBe("queued");
    await core.request(a.peer, "session.gone", {});
    expect(core.registry.outbox().map((entry) => entry.method)).toEqual([
      "session.upsert", "session.upsert", "message.send", "session.gone",
    ]);
    await transport.reconnect();
    expect(transport.calls.map((call) => call.method)).toEqual([
      "session.upsert", "session.upsert", "message.send", "session.gone", "deliveries.resync",
    ]);
    expect(core.registry.outbox()).toHaveLength(0);
    expect(core.registry.get("claude-code:a")?.session.state).toBe("gone");
    const inbox = Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", { unread_only: true }));
    expect(inbox.headers).toHaveLength(1);
    transport.disconnect();
    await transport.reconnect();
    expect(Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", {})).headers).toHaveLength(1);
  });
  it("reincarnates a first-ever offline session revived before the initial hub id is known", async () => {
    const { core, transport } = await fixture({ online: false });
    const first = await hook(core, "a");
    await core.request(first.peer, "session.gone", {});
    const revived = await hook(core, "a", { owner_generation: 1 });
    expect(revived.session).toBeUndefined();
    const operations = core.registry.outbox().filter((entry) => entry.method === "session.upsert").map((entry) => z.object({ op: z.string() }).parse(JSON.parse(entry.params)).op);
    expect(operations).toEqual(["register", "reincarnate"]);
    await transport.reconnect();
    const identity = Identity.parse(await core.request(revived.peer, "whoami"));
    expect(identity.session.incarnation).toBe(1);
    expect(identity.session.state).toBe("active");
    expect(Results["session.list"].parse(await core.request(revived.peer, "session.list", {})).sessions[0]?.state).toBe("active");
    expect(core.registry.outbox()).toHaveLength(0);
  });
  it("resolves gone against the preceding pending reincarnation, including a lost lifecycle ACK", async () => {
    const { core, transport } = await fixture();
    const first = await hook(core, "a");
    const observer = await hook(core, "observer", { ppid: 77 });
    transport.disconnect();
    await core.request(first.peer, "session.gone", {});
    const revived = await hook(core, "a", { owner_generation: 1 });
    await core.request(revived.peer, "session.gone", {});
    const pendingGone = core.registry.outbox().filter((entry) => entry.method === "session.gone").at(-1);
    expect(pendingGone && z.object({ after_reg_id: z.string() }).parse(JSON.parse(pendingGone.params)).after_reg_id).toBeDefined();
    transport.loseAck = "session.upsert";
    await expect(transport.reconnect()).rejects.toThrow(/unavailable/);
    const pendingLifecycle = core.registry.outbox().find((entry) => entry.method === "session.upsert");
    expect(pendingLifecycle).toBeDefined();
    await transport.reconnect();
    const sessions = Results["session.list"].parse(await core.request(observer.peer, "session.list", { state: "gone" })).sessions;
    const ended = sessions.find((session) => session.id === first.session?.id);
    expect(ended?.incarnation).toBe(1);
    expect(ended?.state).toBe("gone");
    expect(core.registry.outbox()).toHaveLength(0);
    const goneCalls = transport.calls.filter((call) => call.method === "session.gone").map((call) => z.object({ incarnation: z.number() }).parse(call.params).incarnation);
    expect(goneCalls).toEqual([0, 1]);
  });
  it("keeps an older gone epoch immutable when a subsequent revival is already queued", async () => {
    const { core, transport } = await fixture();
    const first = await hook(core, "a");
    transport.disconnect();
    await core.request(first.peer, "session.gone", {});
    const second = await hook(core, "a", { owner_generation: 1 });
    await core.request(second.peer, "session.gone", {});
    const third = await hook(core, "a", { owner_generation: 2 });
    await transport.reconnect();
    const identity = Identity.parse(await core.request(third.peer, "whoami"));
    expect(identity.session.incarnation).toBe(2);
    expect(identity.session.state).toBe("active");
    const goneCalls = transport.calls.filter((call) => call.method === "session.gone").map((call) => z.object({ incarnation: z.number() }).parse(call.params).incarnation);
    expect(goneCalls).toEqual([0, 1]);
    // The first epoch's delayed replay must not end the now-live second reincarnation.
    await transport.request("session.gone", { session_id: identity.session.id, incarnation: goneCalls[0] });
    expect(Results["session.list"].parse(await core.request(third.peer, "session.list", {})).sessions[0]?.state).toBe("active");
  });
  it("queues offline sends and delivers once after reconnect, including lost acknowledgement", async () => {
    const { core, transport } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    transport.disconnect();
    const queued = await send(core, a.peer, b.session?.handle ?? "missing");
    expect(queued.status).toBe("queued");
    await transport.reconnect();
    const inbox = Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", { unread_only: true }));
    expect(inbox.headers).toHaveLength(1);
    transport.loseAck = "message.send";
    expect((await send(core, a.peer, b.session?.handle ?? "missing", "lost ack")).status).toBe("queued");
    await transport.reconnect();
    expect(Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", {})).headers).toHaveLength(2);
    expect(core.registry.outbox()).toHaveLength(0);
  });
  it("resync recovers a dropped delivery and never repeats an already attempted sequence", async () => {
    const { core, transport, clock, attempts } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    transport.dropDeliver = true;
    await send(core, a.peer, b.session?.handle ?? "missing");
    await clock.advance(0);
    expect(attempts).toHaveLength(0);
    transport.dropDeliver = false;
    transport.disconnect();
    await transport.reconnect();
    await clock.advance(0);
    expect(attempts).toHaveLength(1);
    transport.disconnect();
    await transport.reconnect();
    await clock.advance(30_000);
    expect(attempts).toHaveLength(1);
    expect(Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", { unread_only: true })).headers).toHaveLength(1);
  });
  it("retains registration and reincarnation replay keys across repeated daemon restart", async () => {
    const home = await mkdtemp(join(tmpdir(), "kom-registry-"));
    cleanup.push(async () => rm(home, { recursive: true, force: true }));
    const dbPath = join(home, "state.db");
    const first = await fixture({ dbPath });
    first.transport.loseAck = "session.upsert";
    await hook(first.core, "a");
    const reg = first.core.registry.outbox()[0]?.params;
    await first.close();
    const second = await fixture({ dbPath, hub: first.hub, online: false });
    expect(second.core.registry.outbox()[0]?.params).toBe(reg);
    await second.transport.reconnect();
    expect(second.core.registry.all()[0]?.session.incarnation).toBe(0);
    await second.close();
    const third = await fixture({ dbPath, hub: first.hub, online: false });
    const reincarnate = third.core.registry.outbox()[0]?.params;
    await third.close();
    const fourth = await fixture({ dbPath, hub: first.hub, online: false });
    expect(fourth.core.registry.outbox()).toHaveLength(1);
    expect(fourth.core.registry.outbox()[0]?.params).toBe(reincarnate);
    await fourth.transport.reconnect();
    expect(fourth.core.registry.all()[0]?.session.incarnation).toBe(1);
  });
  it("blocks replay beyond seven days and exposes a sanitized actionable status", async () => {
    const { core, transport, clock } = await fixture();
    const a = await hook(core, "a", { token: "sensitive-local-token" });
    transport.disconnect();
    await send(core, a.peer, a.session?.handle ?? "missing");
    clock.time = 8 * 24 * 60 * 60 * 1000;
    await transport.reconnect();
    expect(core.status().outbox[0]?.error).toMatch(/replay horizon/);
    expect(JSON.stringify(core.status())).not.toContain("sensitive-local-token");
    expect(Results["inbox.list"].parse(await core.request(a.peer, "inbox.list", {})).headers).toHaveLength(0);
  });
  it("detects PID reuse by process start time even when adapter existence succeeds", async () => {
    let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:8";
    const { core } = await fixture({ alive: false, birth: async () => birth });
    await hook(core, "a");
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:9";
    await core.sweep();
    expect(core.registry.all()[0]?.session.state).toBe("gone");
  });
  it("does not let a failed lifecycle or expired replay unblock dependent commands later", async () => {
    const { core, transport, clock } = await fixture();
    const a = await hook(core, "a");
    transport.disconnect();
    await send(core, a.peer, a.session?.handle ?? "missing", "expired");
    clock.time = 8 * 24 * 60 * 60 * 1000;
    await send(core, a.peer, a.session?.handle ?? "missing", "dependent");
    await transport.reconnect();
    await core.flush();
    expect(core.registry.outbox()).toHaveLength(2);
    expect(Results["inbox.list"].parse(await core.request(a.peer, "inbox.list", {})).headers).toHaveLength(0);
  });
});

describe("wake and receipt boundaries", () => {
  it("coalesces t10/t20 into one trailing wake at t30 and leaves written receipts unread", async () => {
    const { core, clock, attempts } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    await send(core, a.peer, b.session?.handle ?? "missing", "t0");
    await clock.advance(0);
    await clock.advance(10_000);
    await send(core, a.peer, b.session?.handle ?? "missing", "t10");
    await clock.advance(10_000);
    await send(core, a.peer, b.session?.handle ?? "missing", "t20");
    expect(attempts).toHaveLength(1);
    await clock.advance(10_000);
    expect(attempts.map((attempt) => attempt.at)).toEqual([0, 30_000]);
    expect(Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", { unread_only: true })).headers).toHaveLength(3);
  });
  it("cancels trailing native delivery after ack or current DND", async () => {
    const { core, clock, attempts } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    await send(core, a.peer, b.session?.handle ?? "missing");
    await clock.advance(0);
    await clock.advance(10_000);
    const later = await send(core, a.peer, b.session?.handle ?? "missing");
    if (later.status !== "sent") throw new Error("expected sent");
    await core.request(b.peer, "hook.ack", { ids: [later.id] });
    await clock.advance(20_000);
    expect(attempts).toHaveLength(1);
    await send(core, a.peer, b.session?.handle ?? "missing");
    await core.request(await cli(core), "session.dnd", { wake: "off", session: b.session?.id });
    await clock.advance(30_000);
    expect(attempts).toHaveLength(1);
  });
  it("Stop blocks once, ignores reentry and FYI, and resets only on a human prompt", async () => {
    const { core } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    await send(core, a.peer, b.session?.handle ?? "missing");
    expect(PollReply.parse(await core.request(b.peer, "hook.poll", { event: "Stop" })).block).toBe(true);
    expect(PollReply.parse(await core.request(b.peer, "hook.poll", { event: "Stop" })).block).toBe(false);
    expect(core.registry.byId(b.session?.id ?? "")?.session.state).toBe("idle");
    await core.request(b.peer, "hook.poll", { event: "PostToolUse" });
    expect(PollReply.parse(await core.request(b.peer, "hook.poll", { event: "Stop" })).block).toBe(false);
    await core.request(b.peer, "hook.poll", { event: "UserPromptSubmit" });
    expect(PollReply.parse(await core.request(b.peer, "hook.poll", { event: "Stop", stop_hook_active: true })).block).toBe(false);
    expect(PollReply.parse(await core.request(b.peer, "hook.poll", { event: "Stop" })).block).toBe(true);
    const inbox = Results["inbox.list"].parse(await core.request(b.peer, "inbox.list", {}));
    await core.request(b.peer, "hook.ack", { ids: inbox.headers.map((header) => header.id) });
    await core.request(a.peer, "message.send", { message: { to: [b.session?.handle], body: "FYI", priority: "fyi" } });
    await core.request(b.peer, "hook.poll", { event: "UserPromptSubmit" });
    expect(PollReply.parse(await core.request(b.peer, "hook.poll", { event: "Stop" })).block).toBe(false);
  });
  it("preserves DND changed while a native attempt is waiting on its socket", async () => {
    const { core, clock, adapter } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    adapter.deliver = async () => { await held; return { outcome: "written" }; };
    await send(core, a.peer, b.session?.handle ?? "missing");
    await clock.advance(0);
    await core.request(await cli(core), "session.dnd", { wake: "off", session: b.session?.id });
    release();
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(core.registry.byId(b.session?.id ?? "")?.session.wake).toBe("off");
  });
  it("keeps failed lower sequences recoverable when a later delivery is acknowledged", async () => {
    const { core, transport, clock, adapter, attempts } = await fixture();
    const a = await hook(core, "a");
    const b = await hook(core, "b");
    const original = adapter.deliver;
    adapter.deliver = async () => { throw new Error("temporary adapter failure"); };
    const first = await send(core, a.peer, b.session?.handle ?? "missing");
    await clock.advance(0);
    const second = await send(core, a.peer, b.session?.handle ?? "missing");
    if (second.status !== "sent") throw new Error("expected sent");
    await core.request(b.peer, "hook.ack", { ids: [second.id] });
    expect(core.registry.byId(b.session?.id ?? "")?.acked).toBe(0);
    adapter.deliver = original;
    transport.disconnect();
    await transport.reconnect();
    await clock.advance(0);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]?.id).toBe(first.status === "sent" ? first.id : "missing");
  });
  it("restores a pending trailing wake after restart without replaying its first wake", async () => {
    const home = await mkdtemp(join(tmpdir(), "kom-trailing-"));
    cleanup.push(async () => rm(home, { recursive: true, force: true }));
    const clock = new ManualClock();
    const dbPath = join(home, "state.db");
    const first = await fixture({ dbPath, clock });
    const a = await hook(first.core, "a");
    const b = await hook(first.core, "b");
    await send(first.core, a.peer, b.session?.handle ?? "missing", "t0");
    await clock.advance(0);
    await clock.advance(10_000);
    await send(first.core, a.peer, b.session?.handle ?? "missing", "t10");
    await first.close();
    const restarted = await fixture({ dbPath, clock, hub: first.hub });
    await clock.advance(19_999);
    expect(restarted.attempts).toHaveLength(0);
    await clock.advance(1);
    expect(restarted.attempts.map((attempt) => attempt.at)).toEqual([30_000]);
  });
});


describe("Codex root lifecycle", () => {
  it.each(["missing", "ended"])("rejects a %s Codex root hook without registering or choosing another identity", async state => {
    const { core, transport } = await fixture();
    const hello = { protocol_version: PROTOCOL_VERSION, runtime_contract: 4, vendor: "codex", vendor_session_id: "root", pid: 10, ppid: 999, cwd: "/same/repo" };
    const other = core.peer();
    await core.request(other, "ipc.hello", { ...hello, client: "shim", vendor_session_id: "other" });
    await hook(core, "root", { cwd: hello.cwd, ppid: hello.ppid });
    if (state === "ended") {
      const root = core.peer();
      await core.request(root, "ipc.hello", { ...hello, client: "shim" });
      await core.request(root, "session.gone");
    }
    const before = core.registry.all();
    const calls = transport.calls.length;
    const pending = core.peer();
    const expected = { code: -32020, message: expect.stringMatching(/Codex root.*reconnect Kommutator MCP for the current root.*whoami/) };
    await expect(core.request(pending, "ipc.hello", { ...hello, client: "hook", pid: 40 })).rejects.toMatchObject(expected);
    await expect(core.request(pending, "whoami")).rejects.toMatchObject(expected);
    expect(pending.key).toBeUndefined();
    expect(core.registry.all()).toEqual(before);
    expect(transport.calls.slice(calls)).toEqual([]);
    expect(Identity.parse(await core.request(other, "whoami")).session.vendor_session_id).toBe("other");
  });

  it("rejects ambiguous exact Codex registrations without registration advice or a fallback identity", async () => {
    const { core, transport } = await fixture();
    const hello = { protocol_version: PROTOCOL_VERSION, runtime_contract: 4, vendor: "codex", vendor_session_id: "root", pid: 10, ppid: 999, cwd: "/same/repo" };
    await core.request(core.peer(), "ipc.hello", { ...hello, client: "shim" });
    const record = core.registry.get("codex:root");
    if (!record) throw new Error("fixture root was not registered");
    core.registry.save({ ...record, key: "duplicate-root", pid: 20 });
    const before = core.registry.all();
    const calls = transport.calls.length;
    const pending = core.peer();
    await expect(core.request(pending, "ipc.hello", { ...hello, client: "hook", pid: 40 })).rejects.toMatchObject({
      code: -32020, message: "ambiguous Codex root registration; cannot choose a session",
    });
    expect(pending.key).toBeUndefined();
    expect(core.registry.all()).toEqual(before);
    expect(transport.calls.slice(calls)).toEqual([]);
  });

  it("registers two same-cwd roots from shims and does not replace liveness or revive from hooks", async () => {
    const { core } = await fixture();
    const hello = (id: string, client: "shim" | "hook", pid: number) => ({ protocol_version: PROTOCOL_VERSION, runtime_contract: 4, vendor: "codex", vendor_session_id: id, client, pid, ppid: 999, cwd: "/same/repo" });
    const early = core.peer();
    await expect(core.request(early, "ipc.hello", hello("a", "hook", 40))).rejects.toThrow();
    expect(core.registry.all()).toHaveLength(0);
    const a = core.peer(); const b = core.peer();
    await core.request(a, "ipc.hello", hello("a", "shim", 10));
    await core.request(b, "ipc.hello", hello("b", "shim", 20));
    const first = Identity.parse(await core.request(a, "whoami"));
    const second = Identity.parse(await core.request(b, "whoami"));
    expect(first.session.id).not.toBe(second.session.id);
    const hook = core.peer(); await core.request(hook, "ipc.hello", hello("a", "hook", 50));
    expect(core.registry.get("codex:a")?.pid).toBe(10);
    expect(Identity.parse(await core.request(hook, "whoami")).session.incarnation).toBe(first.session.incarnation);
    await core.request(hook, "hook.poll", { event: "PostToolUse" });
    await core.request(hook, "hook.poll", { event: "Stop" });
    const diagnostics = await core.request(await cli(core), "daemon.diagnostics");
    expect(diagnostics).toMatchObject({ codex_sessions: expect.arrayContaining([{ id: first.session.id, shim_alive: true, hook_events: ["PostToolUse", "Stop"] }]) });
    await core.request(hook, "session.gone");
    await expect(core.request(a, "whoami")).rejects.toThrow("bound session has ended");
    await expect(core.request(core.peer(), "ipc.hello", hello("a", "hook", 60))).rejects.toThrow();
    expect(Identity.parse(await core.request(b, "whoami")).session.id).toBe(second.session.id);
    await expect(core.request(core.peer(), "ipc.hello", { client: "shim", pid: 30, vendor: "codex", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, cwd: "/same/repo" })).rejects.toThrow("vendor_session_id");
  });
});

describe("Claude conversation generation fencing", () => {
  it("refreshes repeated SessionStart generation without reincarnating the active conversation", async () => {
    const { core } = await fixture();
    const first = await hook(core, "repeat", { owner_generation: 1 });
    await core.request(first.peer, "session.upsert", { op: "update", session: { role: "developer", status_line: "kept status" } });
    const refreshed = await hook(core, "repeat", { owner_generation: 2 });
    expect(refreshed.session?.id).toBe(first.session?.id);
    expect(refreshed.session?.incarnation).toBe(first.session?.incarnation);
    expect(refreshed.session).toMatchObject({ role: "developer", status_line: "kept status" });
    await expect(core.request(first.peer, "whoami")).rejects.toThrow("owner has changed");
    await expect(hook(core, "repeat", { owner_generation: 1 })).rejects.toThrow("stale or conflicting");
    expect(Identity.parse(await core.request(refreshed.peer, "whoami")).session.id).toBe(first.session?.id);
  });

  it("retires prior same-process conversations and rejects stale, missing and conflicting generations", async () => {
    const { core } = await fixture();
    const a = await hook(core, "resume-a", { owner_generation: 1 });
    const independent = await hook(core, "resume-a", { ppid: 77, owner_generation: 1 });
    const b = await hook(core, "resume-b", { owner_generation: 2 });
    expect(core.registry.byId(a.session?.id ?? "")?.session.state).toBe("gone");
    await expect(core.request(a.peer, "whoami")).rejects.toThrow("ended");
    await expect(hook(core, "resume-a", { owner_generation: 1 })).rejects.toThrow("stale or conflicting");
    await expect(hook(core, "resume-a")).rejects.toThrow("stale or conflicting");
    await expect(hook(core, "resume-a", { owner_generation: 2 })).rejects.toThrow("stale or conflicting");
    expect(Identity.parse(await core.request(independent.peer, "whoami")).session.state).toBe("active");
    const resumed = await hook(core, "resume-a", { owner_generation: 3 });
    expect(resumed.session?.id).toBe(a.session?.id);
    expect(resumed.session?.incarnation).toBe(1);
    expect(core.registry.byId(b.session?.id ?? "")?.session.state).toBe("gone");
    await core.request(resumed.peer, "session.gone");
    await expect(hook(core, "resume-a", { owner_generation: 3 })).rejects.toThrow("stale or conflicting");
  });
  it("does not let a deferred liveness sweep retire a resumed generation with the same PID and birth", async () => {
    let enter: () => void = () => {}, release: () => void = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    let pause = false;
    const { core } = await fixture({ alive: false, birth: async () => {
      if (pause) { pause = false; enter(); await held; return undefined; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    await hook(core, "resume-a", { owner_generation: 1 });
    pause = true;
    const sweep = core.sweep(); await entered;
    await hook(core, "resume-b", { owner_generation: 2 });
    const resumed = await hook(core, "resume-a", { owner_generation: 3 });
    release(); await sweep;
    expect(Identity.parse(await core.request(resumed.peer, "whoami")).session.state).toBe("active");
  });
  it("does not deliver a queued old-generation wake or advance its receipt after an A to B to A switch", async () => {
    const { core, transport, clock, attempts } = await fixture();
    const sender = await hook(core, "sender", { ppid: 77 });
    const a = await hook(core, "resume-a", { owner_generation: 1 });
    let enter: () => void = () => {}, release: () => void = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    transport.afterRequest = async method => { if (method === "inbox.list") { transport.afterRequest = undefined; enter(); await held; } };
    await send(core, sender.peer, a.session?.handle ?? "missing");
    await clock.advance(0); await entered;
    await hook(core, "resume-b", { owner_generation: 2 });
    const resumed = await hook(core, "resume-a", { owner_generation: 3 });
    release(); for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(attempts).toHaveLength(0);
    expect(core.registry.byId(resumed.session?.id ?? "")?.acked).toBe(0);
  });
  it("retains the generation fence across daemon restart", async () => {
    const home = await mkdtemp(join(tmpdir(), "kom-generation-"));
    cleanup.push(async () => rm(home, { recursive: true, force: true }));
    const dbPath = join(home, "state.db");
    const first = await fixture({ dbPath });
    await hook(first.core, "resume-a", { owner_generation: 1 });
    await hook(first.core, "resume-b", { owner_generation: 2 });
    await first.close();
    const second = await fixture({ dbPath, hub: first.hub });
    await expect(hook(second.core, "resume-a", { owner_generation: 1 })).rejects.toThrow("stale or conflicting");
    expect((await hook(second.core, "resume-b", { owner_generation: 2 })).session?.state).toBe("active");
  });
});


describe("Claude liveness recovery and diagnostics", () => {
  it("retains the mailbox across unavailable birth probes and adapter failures without a new incarnation", async () => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core, adapter } = await fixture({ alive: true, birth: async () => birth, exists: () => true });
    const first = await hook(core, "uncertain", { owner_generation: 1 });
    birth = undefined;
    await core.sweep();
    expect(core.registry.byId(first.session?.id ?? "")?.session.state).toBe("active");
    expect(core.lastError).toContain("process-birth-unavailable");
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    adapter.isAlive = async () => false;
    await core.sweep();
    expect(core.registry.byId(first.session?.id ?? "")?.session.incarnation).toBe(first.session?.incarnation);
    expect(core.registry.byId(first.session?.id ?? "")?.session.state).toBe("active");
    adapter.isAlive = async () => { throw new Error("secret must not be logged"); };
    await core.sweep();
    expect(core.lastError).toContain("adapter-unavailable");
    expect(core.lastError).not.toContain("secret");
  });

  it("recovers a proven liveness retirement through a fresh same-generation hook while old peers stay fenced", async () => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core } = await fixture({ alive: true, birth: async () => birth, exists: () => false });
    const first = await hook(core, "recover", { owner_generation: 1 });
    birth = undefined;
    await core.sweep();
    expect(core.registry.byId(first.session?.id ?? "")?.goneReason).toBe("liveness");
    expect(core.lastError).toContain('"event":"session.gone"');
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const revived = await hook(core, "recover", { owner_generation: 1 });
    expect(revived.session?.id).toBe(first.session?.id);
    expect(revived.session?.incarnation).toBe((first.session?.incarnation ?? 0) + 1);
    expect(core.registry.byId(first.session?.id ?? "")?.goneReason).toBeUndefined();
    await expect(core.request(first.peer, "whoami")).rejects.toThrow("ended");
    await expect(core.request(revived.peer, "whoami")).resolves.toMatchObject({ session: { id: first.session?.id } });
  });

  it("does not recover an explicit end or a legacy unknown gone record at the same generation", async () => {
    const { core } = await fixture();
    const ended = await hook(core, "explicit-end", { owner_generation: 1 });
    await core.request(ended.peer, "session.gone");
    expect(core.registry.byId(ended.session?.id ?? "")?.goneReason).toBe("session-end");
    await expect(hook(core, "explicit-end", { owner_generation: 1 })).rejects.toThrow("/exit, then claude --resume");
    const legacy = core.registry.byId(ended.session?.id ?? "");
    if (!legacy) throw new Error("missing fixture");
    delete legacy.goneReason; core.registry.save(legacy);
    await expect(hook(core, "explicit-end", { owner_generation: 1 })).rejects.toThrow("/exit, then claude --resume");
    const resumed = await hook(core, "explicit-end", { owner_generation: 2 });
    expect(resumed.session?.id).toBe(ended.session?.id);
  });

  it("reports exact gone caller health without registering or exposing private fields", async () => {
    const { core, transport } = await fixture();
    const first = await hook(core, "diagnostic", { owner_generation: 1, token: "private-token" });
    await core.request(first.peer, "session.gone");
    const caller = { vendor: "claude-code", vendor_session_id: "diagnostic", pid: 55, process_started_at: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1", owner_generation: 1 };
    const operator = await cli(core);
    const before = core.registry.all(); const pending = core.registry.outbox(); const calls = transport.calls.length;
    const result = await core.request(operator, "daemon.status", { caller });
    expect(result).toMatchObject({ health: { state: "degraded" }, caller: { state: "gone", reason: "session-end", session_id: first.session?.id } });
    expect(JSON.stringify(result)).not.toContain("private-token");
    expect(core.registry.all()).toEqual(before); expect(core.registry.outbox()).toEqual(pending); expect(transport.calls).toHaveLength(calls);
    expect(await core.request(operator, "daemon.status", { caller: { ...caller, pid: 77 } })).toMatchObject({ caller: { state: "unavailable" } });
    expect(await core.request(operator, "daemon.status", { caller: { ...caller, process_started_at: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:9" } })).toMatchObject({ caller: { state: "conflicting" } });
    await expect(core.request(operator, "daemon.status", { caller: { ...caller, pid: -1 } })).rejects.toThrow("invalid daemon.status");
    await expect(core.request(first.peer, "daemon.status", { caller })).rejects.toThrow();
  });

  it("identifies heartbeat failures by session and safe category without raw transport error text", async () => {
    const { core, transport } = await fixture();
    const first = await hook(core, "heartbeat", { owner_generation: 1 });
    transport.afterRequest = async method => { if (method === "session.heartbeat") throw new RpcError(-32004, "secret-token body"); };
    await core.sweep();
    expect(core.lastError).toContain(first.session?.id);
    expect(core.lastError).toContain("session.heartbeat-failed");
    expect(core.lastError).toContain("rpc:-32004");
    expect(core.lastError).not.toContain("secret-token");
    expect(core.registry.byId(first.session?.id ?? "")?.session.state).toBe("active");
  });
});

describe("Claude recovery QA boundaries", () => {
  it("keeps an owner active when both process probes are unknown or birth probing throws", async () => {
    let uncertain = false;
    const { core } = await fixture({ alive: true, exists: () => undefined,
      birth: async () => { if (uncertain) throw new Error("ps denied private details"); return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"; } });
    const first = await hook(core, "unknown-probes", { owner_generation: 1 });
    uncertain = true;
    await core.sweep();
    expect(core.registry.byId(first.session?.id ?? "")?.session).toMatchObject({ state: "active", incarnation: first.session?.incarnation });
    expect(core.lastError).toContain("process-birth-unavailable");
    expect(core.lastError).not.toContain("private details");
  });

  it("rechecks caller registration after an asynchronous birth probe overlaps SessionEnd", async () => {
    let release: ((birth: string) => void) | undefined;
    let probed!: () => void;
    const probing = new Promise<void>(resolve => { probed = resolve; });
    let delay = false;
    const { core } = await fixture({ birth: async () => { if (!delay) return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"; delay = false; return new Promise<string>(resolve => { release = resolve; probed(); }); } });
    const first = await hook(core, "status-race", { owner_generation: 1 });
    const operator = await cli(core);
    delay = true;
    const pending = core.request(operator, "daemon.status", { caller: {
      vendor: "claude-code", vendor_session_id: "status-race", pid: 55,
      process_started_at: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1", owner_generation: 1,
    } });
    await probing;
    await core.request(first.peer, "session.gone");
    if (!release) throw new Error("status never probed the owner");
    release("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
    expect(await pending).toMatchObject({ health: { state: "degraded" }, caller: { state: "gone", reason: "session-end" } });
  });

  it("preserves unread hub messages and membership across liveness recovery without implicit receipts", async () => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core, transport } = await fixture({ alive: true, birth: async () => birth, exists: () => false });
    const recipient = await hook(core, "recipient-recovery", { owner_generation: 1 });
    const sender = await hook(core, "sender-recovery", { owner_generation: 1, ppid: 77 });
    const identity = Identity.parse(await core.request(recipient.peer, "whoami"));
    const sent = await send(core, sender.peer, `${identity.session.name}@${identity.session.host}`, "retained unread message");
    if (sent.status !== "sent") throw new Error("online fixture did not send");
    birth = undefined;
    await core.sweep();
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const revived = await hook(core, "recipient-recovery", { owner_generation: 1 });
    expect(revived.session?.id).toBe(recipient.session?.id);
    expect(Identity.parse(await core.request(revived.peer, "whoami")).topics).toEqual(identity.topics);
    expect(await core.request(revived.peer, "inbox.list", { unread_only: true })).toMatchObject({ headers: [expect.objectContaining({ id: sent.id, preview: "retained unread message", state: "unread" })] });
    expect(transport.calls.filter(call => call.method === "receipt.mark")).toEqual([]);
  });
});

describe("Same-generation retirement lifecycle fence", () => {
  it.each(["written", "accepted"] as const)("rejects an old %s native completion and reschedules its coalesced wake after recovery", async outcome => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core, adapter, clock, transport } = await fixture({ alive: true, birth: async () => birth, exists: () => false });
    const sender = await hook(core, "epoch-sender", { ppid: 77 });
    const receiver = await hook(core, "epoch-receiver", { owner_generation: 1 });
    let enter: () => void = () => {}, release: () => void = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    let attempts = 0;
    adapter.deliver = async () => { attempts++; if (attempts === 1) { enter(); await held; } return { outcome }; };
    await send(core, sender.peer, receiver.session?.handle ?? "missing");
    await clock.advance(0); await entered;
    const before = core.registry.byId(receiver.session?.id ?? "");
    birth = undefined; await core.sweep();
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const revived = await hook(core, "epoch-receiver", { owner_generation: 1 });
    expect(revived.session?.id).toBe(receiver.session?.id);
    expect(core.registry.byId(receiver.session?.id ?? "")?.lifecycleEpoch).toBeGreaterThan(before?.lifecycleEpoch ?? 0);
    await clock.advance(0); // The recovery wake must join, never parallel the old native call.
    expect(attempts).toBe(1);
    release(); for (let i = 0; i < 80; i++) await Promise.resolve();
    const current = core.registry.byId(receiver.session?.id ?? "");
    expect(current?.acked).toBe(0);
    expect(current?.lastWake).toBeUndefined();
    expect(core.registry.pending(receiver.session?.id ?? "")).toHaveLength(1);
    expect(attempts).toBe(1);
    expect(transport.calls.filter(call => call.method === "receipt.mark")).toHaveLength(0);
    await clock.advance(0);
    for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(attempts).toBe(2);
    expect(core.registry.byId(receiver.session?.id ?? "")?.acked).toBe(1);
    expect(transport.calls.filter(call => call.method === "receipt.mark")).toHaveLength(outcome === "accepted" ? 1 : 0);
  });

  it("does not let an old liveness probe retire a same-generation recovery", async () => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    let pause = false;
    let enter: () => void = () => {}, release: () => void = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const { core } = await fixture({ alive: true, exists: () => false, birth: async () => {
      if (pause) { pause = false; enter(); await held; return undefined; }
      return birth;
    } });
    const original = await hook(core, "epoch-sweep", { owner_generation: 1 });
    pause = true; const delayed = core.sweep(); await entered;
    birth = undefined; await core.sweep();
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"; await hook(core, "epoch-sweep", { owner_generation: 1 });
    release(); await delayed;
    expect(core.registry.byId(original.session?.id ?? "")?.session.state).toBe("active");
  });
});

describe("Recovered lifecycle pending wake scheduling", () => {
  it.each(["on", "off"] as const)("resumes a canceled cooldown wake after recovery with wake %s", async wake => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core, clock, attempts } = await fixture({ alive: true, birth: async () => birth, exists: () => false });
    const sender = await hook(core, "cooldown-sender", { ppid: 77 });
    const receiver = await hook(core, "cooldown-receiver", { owner_generation: 1 });
    await send(core, sender.peer, receiver.session?.handle ?? "missing", "first");
    await clock.advance(0); for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(attempts).toHaveLength(1);
    await send(core, sender.peer, receiver.session?.handle ?? "missing", "second");
    await clock.advance(1);
    expect(attempts).toHaveLength(1);
    if (wake === "off") await core.request(receiver.peer, "session.upsert", { op: "update", session: { wake } });
    birth = undefined; await core.sweep();
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"; await hook(core, "cooldown-receiver", { owner_generation: 1 });
    await clock.advance(30_000); for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(attempts).toHaveLength(wake === "on" ? 2 : 1);
    expect(core.registry.pending(receiver.session?.id ?? "")).toHaveLength(wake === "on" ? 0 : 1);
  });

  it("reschedules retained work when the old run drains before recovery", async () => {
    let birth: string | undefined = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core, adapter, clock } = await fixture({ alive: true, birth: async () => birth, exists: () => false });
    const sender = await hook(core, "drain-sender", { ppid: 77 });
    const receiver = await hook(core, "drain-receiver", { owner_generation: 1 });
    let enter: () => void = () => {}, release: () => void = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    let attempts = 0;
    adapter.deliver = async () => { attempts++; if (attempts === 1) { enter(); await held; } return { outcome: "written" }; };
    await send(core, sender.peer, receiver.session?.handle ?? "missing");
    await clock.advance(0); await entered;
    birth = undefined; await core.sweep();
    release(); for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(core.registry.byId(receiver.session?.id ?? "")?.acked).toBe(0);
    expect(core.registry.byId(receiver.session?.id ?? "")?.lastWake).toBeUndefined();
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"; await hook(core, "drain-receiver", { owner_generation: 1 });
    await clock.advance(0); for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(attempts).toBe(2);
    expect(core.registry.pending(receiver.session?.id ?? "")).toHaveLength(0);
  });
});

describe("explicit CLI board reads", () => {
  it("reads only the selected session's joined boards without side effects, including in DND", async () => {
    const { core, transport } = await fixture();
    const { peer, session } = await hook(core, "board-owner");
    const manager = await cli(core);
    await core.request(peer, "topic.join", { name: "board-read-test" });
    await core.request(peer, "board.put", { topic: "board-read-test", key: "decisions", body: "Read me" });
    await core.request(manager, "session.dnd", { session: session!.id, wake: "off" });
    const before = core.registry.all();
    const outbox = core.registry.outbox().length;
    transport.calls.length = 0;
    const params = { session_id: session!.id, topic: "board-read-test" };
    expect(await core.request(manager, "board.get", params)).toMatchObject({ entries: [{ key: "decisions", body: "Read me", version: 1 }] });
    expect(await core.request(manager, "board.get", { ...params, key: "missing" })).toEqual({ entries: [] });
    expect(core.registry.all()).toEqual(before);
    expect(core.registry.outbox().length).toBe(outbox);
    expect(await core.request(manager, "board.keys", params)).toEqual({ keys: ["decisions"], more: false, next_after_key: null });
    expect(transport.calls.map(call => call.method)).toEqual(["board.get", "board.get", "board.keys"]);
    await core.request(peer, "topic.leave", { name: "board-read-test" });
    await expect(core.request(manager, "board.keys", params)).rejects.toThrow("membership");
    await expect(core.request(manager, "board.get", params)).rejects.toThrow("membership");
  });

  it("rejects inferred, unknown, gone and forged identities without forwarding", async () => {
    const { core, transport } = await fixture();
    const { peer, session } = await hook(core, "board-owner");
    const manager = await cli(core);
    transport.calls.length = 0;
    for (const params of [
      { topic: "global" }, { session_id: "unknown", topic: "global" },
      { session_id: session!.handle, topic: "global" }, { session_id: session!.id, topic: "global", body: "write" },
    ]) await expect(core.request(manager, "board.get", params)).rejects.toThrow();
    await expect(core.request(peer, "board.get", { session_id: session!.id, topic: "global" })).rejects.toThrow("identity");
    const record = core.registry.all()[0]!;
    record.session.state = "gone";
    core.registry.save(record);
    await expect(core.request(manager, "board.get", { session_id: session!.id, topic: "global" })).rejects.toThrow("live local session");
    expect(transport.calls).toEqual([]);
  });

  it("fails on offline transport and discards a response after lifecycle changes", async () => {
    const { core, transport } = await fixture();
    const { session } = await hook(core, "board-owner");
    const manager = await cli(core);
    const params = { session_id: session!.id, topic: "global" };
    transport.afterRequest = async method => {
      if (method === "board.get") {
        const record = core.registry.all()[0]!;
        record.lifecycleEpoch = (record.lifecycleEpoch ?? 0) + 1;
        core.registry.save(record);
      }
    };
    await expect(core.request(manager, "board.get", params)).rejects.toThrow("session changed");
    transport.disconnect();
    await expect(core.request(manager, "board.get", params)).rejects.toBeInstanceOf(OfflineError);
    expect(core.registry.outbox().length).toBe(0);
  });
});

describe("delivery reliability diagnostics and explicit watch", () => {
  it("defers Codex ownership with missing birth without retiring or mutating an existing root", async () => {
    let birth: string | undefined;
    const { core, transport } = await fixture({ birth: async () => birth, exists: () => true, alive: false });
    const hello = { client: "shim", protocol_version: 1, runtime_contract: 4, vendor: "codex", vendor_session_id: "root-one", pid: 77, cwd: "/shared" };
    await expect(core.request(core.peer(), "ipc.hello", hello)).rejects.toThrow("ownership unavailable");
    expect(core.registry.all()).toEqual([]);
    birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    await core.request(core.peer(), "ipc.hello", hello);
    const before = core.registry.all();
    const count = transport.calls.length;
    birth = undefined;
    await expect(core.request(core.peer(), "ipc.hello", hello)).rejects.toThrow("ownership unavailable");
    await core.sweep();
    expect(core.registry.all()).toEqual(before);
    expect(transport.calls.slice(count).filter(call => call.method === "session.upsert" || call.method === "session.gone")).toEqual([]);
  });

  it.each(["missing", "throwing"])("preserves an ended Codex root when its birth probe is %s", async mode => {
    let uncertain = false;
    const { core, transport } = await fixture({ birth: async () => {
      if (!uncertain) return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
      if (mode === "throwing") throw new Error("private process-probe details");
      return undefined;
    } });
    const hello = { client: "shim", protocol_version: 1, runtime_contract: 4, vendor: "codex", vendor_session_id: "ended-root", pid: 77, cwd: "/shared" };
    const peer = core.peer();
    await core.request(peer, "ipc.hello", hello);
    await core.request(peer, "session.gone");
    const before = structuredClone(core.registry.all());
    const calls = transport.calls.length;
    uncertain = true;
    await expect(core.request(core.peer(), "ipc.hello", hello)).rejects.toThrow("Codex process ownership unavailable");
    expect(core.registry.all()).toEqual(before);
    expect(transport.calls.slice(calls)).toEqual([]);
    uncertain = false;
    await core.request(core.peer(), "ipc.hello", hello);
    expect(core.registry.all()[0]?.session.state).not.toBe("gone");
    expect(core.registry.all()[0]?.session.id).toBe(before[0]?.session.id);
  });

  it("reports exact Codex roots sharing a shim without registration or global-health substitution", async () => {
    const { core } = await fixture();
    const first = core.peer(), second = core.peer(), cli = core.peer();
    for (const [peer, id] of [[first, "linux-v1:01234567-89ab-cdef-0123-456789abcdef:2"], [second, "second"]] as const) {
      await core.request(peer, "ipc.hello", { client: "shim", protocol_version: 1, runtime_contract: 4, vendor: "codex", vendor_session_id: id, pid: 77, cwd: "/same" });
    }
    await core.request(first, "session.gone");
    await core.request(cli, "ipc.hello", { client: "cli", protocol_version: 1, runtime_contract: 4, pid: 88 });
    const before = core.registry.all();
    for (const [id, state] of [["linux-v1:01234567-89ab-cdef-0123-456789abcdef:2", "gone"], ["second", "active"], ["absent", "unavailable"]]) {
      expect(await core.request(cli, "daemon.status", { caller: { vendor: "codex", vendor_session_id: id, pid: 77, process_started_at: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1" } })).toMatchObject({ caller: { state } });
    }
    expect(core.registry.all()).toEqual(before);
  });

  it("authorizes exact local watch and suppresses a response after DND or lifecycle changes", async () => {
    const { core, transport } = await fixture();
    const { peer, session } = await hook(core, "watch-owner");
    const cli = core.peer();
    await core.request(cli, "ipc.hello", { client: "cli", protocol_version: 1, runtime_contract: 4, pid: 88 });
    await core.request(peer, "topic.join", { name: "test-feedback" });
    const params = { session_id: session!.id, topic: "test-feedback", since_seq: 0 };
    await expect(core.request(peer, "watch.poll", params)).rejects.toThrow();
    await expect(core.request(cli, "watch.poll", { ...params, session_id: "remote-session" })).rejects.toThrow("exact existing local");
    const before = core.registry.all();
    expect(await core.request(cli, "watch.poll", params)).toMatchObject({ state: "watching", headers: [] });
    expect(core.registry.all()).toEqual(before);
    transport.afterRequest = async method => {
      if (method === "watch.poll") {
        const record = core.registry.all()[0]!;
        record.session.wake = "off";
        core.registry.save(record);
      }
    };
    expect(await core.request(cli, "watch.poll", params)).toEqual({ state: "dnd", headers: [], cursor: 0, more: false });
    const record = core.registry.all()[0]!;
    record.session.wake = "on"; core.registry.save(record);
    transport.afterRequest = async method => {
      if (method === "watch.poll") { const current = core.registry.all()[0]!; current.lifecycleEpoch = (current.lifecycleEpoch ?? 0) + 1; core.registry.save(current); }
    };
    expect(await core.request(cli, "watch.poll", params)).toEqual({ state: "gone", headers: [], cursor: 0, more: false });
  });
});

describe("watch authorization after a pause", () => {
  it("rejects revoked membership when DND ends without emitting paused deliveries", async () => {
    const { core, transport } = await fixture();
    const { peer, session } = await hook(core, "paused-watch");
    const manager = await cli(core);
    await core.request(peer, "topic.join", { name: "private-feedback" });
    const params = { session_id: session!.id, topic: "private-feedback", since_seq: 0 };
    const record = core.registry.byId(session!.id)!;
    record.session.wake = "off";
    core.registry.save(record);
    await core.request(peer, "topic.leave", { name: "private-feedback" });
    const calls = transport.calls.length;
    expect(await core.request(manager, "watch.poll", params)).toEqual({ state: "dnd", headers: [], cursor: 0, more: false });
    expect(transport.calls).toHaveLength(calls);
    record.session.wake = "on";
    core.registry.save(record);
    await expect(core.request(manager, "watch.poll", params)).rejects.toThrow();
  });
});


it.each([true, false])("rejects malformed agent and human sends before enqueue, online=%s", async online => {
  const { core, transport } = await fixture({ online });
  const agent = await hook(core, "sender");
  const operator = await cli(core);
  const before = core.registry.outbox();
  const registrationsBefore = core.registry.all();
  const sentBefore = transport.calls.filter(call => call.method === "message.send").length;
  for (const address of ["agentic-forge-feedback", "topic:", "@role:", "name@bad host", ""]) {
    const message = { to: ["valid@host", address], body: "must not queue" };
    await expect(core.request(agent.peer, "message.send", { message })).rejects.toThrow("bad address");
    await expect(core.request(operator, "human.send", { message })).rejects.toThrow("bad address");
    expect(core.registry.outbox()).toEqual(before);
    expect(core.registry.all()).toEqual(registrationsBefore);
  }
  expect(transport.calls.filter(call => call.method === "message.send")).toHaveLength(sentBefore);
});

it("preserves valid address forms and payload bytes in offline outbox entries", async () => {
  const { core } = await fixture({ online: false });
  const agent = await hook(core, "sender");
  const to = [" Reviewer@Laptop ", "@ROLE:executor", "topic:project:github.com/team/repo", "all", "topic:legacy name", " @PROJECT "];
  expect(await core.request(agent.peer, "message.send", { message: { to, body: "offline" } })).toMatchObject({ status: "queued" });
  const entries = core.registry.outbox().filter(entry => entry.method === "message.send");
  expect(entries).toHaveLength(1);
  expect(JSON.parse(entries[0]!.params).message.to).toEqual(to);
});


async function retirementHome() {
  const home = await mkdtemp(join(tmpdir(), "kom-retirement-"));
  cleanup.push(async () => { await rm(home, { recursive: true, force: true }); });
  return join(home, "state.db");
}

it("reconciles durable vendor retirement before listings, once, without ending another owner", async () => {
  const { core, transport, adapter } = await fixture({ dbPath: await retirementHome() });
  const ended = await hook(core, "conversation", { owner_generation: 1 });
  const observer = await hook(core, "conversation", { ppid: 56, owner_generation: 1 });
  adapter.isEnded = async record => record.pid === 55;
  await core.request(observer.peer, "session.list", { state: "gone" });
  expect(core.registry.byId(ended.session!.id)?.goneReason).toBe("session-end");
  expect(core.registry.byId(observer.session!.id)?.session.state).not.toBe("gone");
  await core.sweep();
  expect(transport.calls.filter(call => call.method === "session.gone")).toHaveLength(1);
  await expect(hook(core, "conversation", { owner_generation: 1 })).rejects.toThrow();
  adapter.isEnded = async () => false;
  expect((await hook(core, "conversation", { owner_generation: 2 })).session?.state).not.toBe("gone");
});

it("persists a swept retirement offline and replays its same outbox entry after restart", async () => {
  const dbPath = await retirementHome();
  const first = await fixture({ dbPath });
  const ended = await hook(first.core, "conversation", { owner_generation: 1 });
  first.transport.disconnect();
  first.adapter.isEnded = async () => true;
  await first.core.sweep();
  const entries = first.core.registry.outbox();
  expect(entries).toHaveLength(1);
  expect(entries[0]?.method).toBe("session.gone");
  await first.core.sweep();
  expect(first.core.registry.outbox()).toEqual(entries);
  await first.close();
  const restarted = await fixture({ dbPath, hub: first.hub, online: false, ended: async () => true });
  expect(restarted.core.registry.outbox()).toEqual(entries);
  expect(restarted.core.registry.byId(ended.session!.id)?.goneReason).toBe("session-end");
  await restarted.transport.reconnect();
  expect(restarted.core.registry.outbox()).toEqual([]);
  expect(restarted.transport.calls.filter(call => call.method === "session.upsert")).toEqual([]);
});

it("reconciles a marker at startup before queuing reincarnation", async () => {
  const dbPath = await retirementHome();
  const first = await fixture({ dbPath });
  const owner = await hook(first.core, "conversation", { owner_generation: 1 });
  await first.close();
  const restarted = await fixture({ dbPath, hub: first.hub, ended: async () => true });
  expect(restarted.core.registry.byId(owner.session!.id)?.goneReason).toBe("session-end");
  expect(restarted.transport.calls.filter(call => call.method === "session.upsert")).toEqual([]);
  expect(restarted.transport.calls.filter(call => call.method === "session.gone")).toHaveLength(1);
});

it.each(["generation", "epoch"])("fences a positive retirement probe against a concurrent %s change", async changed => {
  const { core, adapter } = await fixture({ dbPath: await retirementHome() });
  const owner = await hook(core, "conversation", { owner_generation: 1 });
  let release!: (ended: boolean) => void;
  let probed!: () => void;
  const started = new Promise<void>(resolve => { probed = resolve; });
  let firstProbe = true;
  adapter.isEnded = async () => {
    if (!firstProbe) return false;
    firstProbe = false;
    probed(); return new Promise<boolean>(resolve => { release = resolve; });
  };
  const pending = core.sweep();
  await started;
  if (changed === "generation") await hook(core, "conversation", { owner_generation: 2 });
  else {
    const record = core.registry.byId(owner.session!.id)!;
    record.lifecycleEpoch = (record.lifecycleEpoch ?? 0) + 1;
    core.registry.save(record);
  }
  release(true);
  await pending;
  expect(core.registry.byId(owner.session!.id)?.session.state).not.toBe("gone");
});


it("upgrades liveness retirement to explicit end without replacing its queued gone operation", async () => {
  const { core, transport, adapter } = await fixture({ dbPath: await retirementHome(), alive: false, exists: () => false });
  const owner = await hook(core, "conversation", { owner_generation: 1 });
  transport.disconnect();
  adapter.isAlive = async () => false;
  await core.sweep();
  expect(core.registry.byId(owner.session!.id)?.goneReason).toBe("liveness");
  const outbox = core.registry.outbox();
  expect(outbox.filter(entry => entry.method === "session.gone")).toHaveLength(1);
  adapter.isEnded = async () => true;
  // A delayed same-generation hook must consult the marker before the next sweep.
  await expect(hook(core, "conversation", { owner_generation: 1 })).rejects.toThrow();
  expect(core.registry.byId(owner.session!.id)?.goneReason).toBe("session-end");
  expect(core.registry.outbox()).toEqual(outbox);
  adapter.isAlive = async () => true;
  await expect(hook(core, "conversation", { owner_generation: 1 })).rejects.toThrow();
  adapter.isEnded = async () => false;
  await hook(core, "conversation", { owner_generation: 2 });
  expect(core.registry.byId(owner.session!.id)?.session.state).not.toBe("gone");
});


it("returns local status while a connected hub stalls an outbox acknowledgement", async () => {
  const { core, transport } = await fixture();
  const owner = await hook(core, "status-owner", { owner_generation: 1 });
  const operator = await cli(core);
  const record = core.registry.byId(owner.session!.id)!;
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  transport.afterRequest = async () => stalled;
  core.registry.enqueue(record.key, "session.heartbeat", { session_id: owner.session!.id, state: "active" }, 0);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      core.request(operator, "daemon.status"),
      new Promise(resolve => { timeout = setTimeout(() => resolve("blocked on hub"), 500); }),
    ]);
    expect(result).toMatchObject({ runtime_contract: 4, daemon: { running: true } });
    expect(core.registry.outbox()).toHaveLength(1);
  } finally {
    if (timeout) clearTimeout(timeout);
    release();
    await core.flush();
  }
});


it("returns a local status snapshot while durable retirement evidence probing stalls", async () => {
  const { core, adapter } = await fixture({ dbPath: await retirementHome() });
  await hook(core, "status-owner", { owner_generation: 1 });
  const operator = await cli(core);
  let release!: (ended: boolean) => void;
  adapter.isEnded = async () => new Promise<boolean>(resolve => { release = resolve; });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      core.request(operator, "daemon.status"),
      new Promise(resolve => { timeout = setTimeout(() => resolve("blocked on marker"), 500); }),
    ]);
    expect(result).toMatchObject({ runtime_contract: 4, daemon: { running: true } });
  } finally {
    if (timeout) clearTimeout(timeout);
    release(false);
    await new Promise<void>(resolve => setImmediate(resolve));
    await core.flush();
  }
});

function registrationGate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function drainRegistrationMicrotasks() { for (let i = 0; i < 50; i++) await Promise.resolve(); }

describe("accepted manual Claude registration binding", () => {
  it("waits for accepted local registration after the hook disconnects, without registering again", async () => {
    const gate = registrationGate<string | undefined>();
    let delay = false;
    const { core, clock, transport } = await fixture({ birth: async () => {
      if (delay) { delay = false; return gate.promise; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    const peer = await shim(core, "pending");
    const hookPeer = core.peer();
    delay = true;
    const registering = core.request(hookPeer, "ipc.hello", { client: "hook", protocol_version: PROTOCOL_VERSION, runtime_contract: 4,
      pid: 1000, ppid: 55, vendor: "claude-code", vendor_session_id: "pending", cwd: "/repo" });
    await drainRegistrationMicrotasks();
    core.disconnect(hookPeer);
    let settled = false;
    const identity = core.request(peer, "whoami").then(value => ({ value }), error => ({ error: error as unknown }))
      .finally(() => { settled = true; });
    try {
      await drainRegistrationMicrotasks();
      expect(settled).toBe(false);
      expect(clock.timers.size).toBe(1);
      gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
      await registering;
      const result = await identity;
      if (!("value" in result)) throw result.error;
      expect(Identity.parse(result.value).session.vendor_session_id).toBe("pending");
      expect(clock.timers.size).toBe(0);
      expect(transport.calls.filter(call => call.method === "session.upsert")).toHaveLength(1);
    } finally {
      gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
      await registering;
      await identity;
    }
  });

  it.each([{ id: "different", ppid: 55 }, { id: "pending", ppid: 77 }])("does not wait for an unrelated accepted owner $id/$ppid", async ({ id, ppid }) => {
    const gate = registrationGate<string | undefined>();
    let delay = false;
    const { core, clock } = await fixture({ birth: async () => {
      if (delay) { delay = false; return gate.promise; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    const peer = await shim(core, "pending");
    delay = true;
    const registering = hook(core, id, { ppid });
    await drainRegistrationMicrotasks();
    await expect(core.request(peer, "whoami")).rejects.toThrow(/not registered/);
    expect(clock.timers.size).toBe(0);
    gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); await registering;
  });

  it("bounds the wait without cancelling the accepted registration", async () => {
    const gate = registrationGate<string | undefined>();
    let delay = false;
    const { core, clock } = await fixture({ birth: async () => {
      if (delay) { delay = false; return gate.promise; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    const peer = await shim(core, "pending"); delay = true;
    const registering = hook(core, "pending");
    await drainRegistrationMicrotasks();
    const identity = expect(core.request(peer, "whoami")).rejects.toThrow(/still pending/);
    await drainRegistrationMicrotasks();
    await clock.advance(250); await identity;
    expect(clock.timers.size).toBe(0);
    gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); await registering;
    expect(Identity.parse(await core.request(peer, "whoami")).session.vendor_session_id).toBe("pending");
  });

  it("does not turn a failed hook registration into shim authority", async () => {
    const gate = registrationGate<string | undefined>();
    let delay = false;
    const { core, clock } = await fixture({ birth: async () => {
      if (delay) { delay = false; return gate.promise; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    const peer = await shim(core, "pending"); delay = true;
    const registering = expect(hook(core, "pending")).rejects.toThrow(/ownership unavailable/);
    await drainRegistrationMicrotasks();
    const identity = expect(core.request(peer, "whoami")).rejects.toThrow(/did not establish/);
    await drainRegistrationMicrotasks(); gate.resolve(undefined);
    await registering; await identity;
    expect(core.registry.all()).toHaveLength(0);
    expect(clock.timers.size).toBe(0);
  });

  it("re-probes the pinned birth after completion and rejects PID reuse", async () => {
    const gate = registrationGate<string | undefined>();
    let delay = false; let birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    const { core, clock } = await fixture({ birth: async () => {
      if (delay) { delay = false; return gate.promise; }
      return birth;
    } });
    const peer = await shim(core, "pending"); delay = true;
    const registering = hook(core, "pending"); await drainRegistrationMicrotasks();
    const identity = expect(core.request(peer, "whoami")).rejects.toThrow(/owner has changed/);
    await drainRegistrationMicrotasks(); birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:10"; gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
    await registering; await identity;
    expect(clock.timers.size).toBe(0);
  });

  it.each(["ended", "superseded"] as const)("rechecks a registration %s while its completion is being observed", async terminal => {
    const registration = registrationGate<string | undefined>();
    const recheck = registrationGate<string | undefined>();
    const recheckStarted = registrationGate<void>();
    let probes = 0;
    const { core, clock } = await fixture({ birth: async () => {
      probes++;
      if (probes === 2) return registration.promise;
      if (probes === 4) { recheckStarted.resolve(); return recheck.promise; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    const peer = await shim(core, "pending");
    const registering = hook(core, "pending"); await drainRegistrationMicrotasks();
    const identity = expect(core.request(peer, "whoami")).rejects.toThrow(/not registered|owner has changed|ended/);
    await drainRegistrationMicrotasks(); registration.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
    const registered = await registering; await recheckStarted.promise;
    if (terminal === "ended") await core.request(registered.peer, "session.gone");
    else await hook(core, "successor", { owner_generation: 1 });
    recheck.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); await identity;
    expect(clock.timers.size).toBe(0);
  });

  it.each(["disconnect", "shutdown"] as const)("cancels waiters on %s and safely settles late registration", async action => {
    const gate = registrationGate<string | undefined>(); let delay = false;
    const { core, clock, close } = await fixture({ birth: async () => {
      if (delay) { delay = false; return gate.promise; }
      return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
    } });
    const peer = await shim(core, "pending"); delay = true;
    const registering = hook(core, "pending").then(() => undefined, error => error as unknown);
    await drainRegistrationMicrotasks();
    const identity = expect(core.request(peer, "whoami")).rejects.toThrow(action === "shutdown" ? /stopping/ : /connection closed/);
    await drainRegistrationMicrotasks();
    if (action === "shutdown") await close(); else core.disconnect(peer);
    await identity; expect(clock.timers.size).toBe(0);
    gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
    if (action === "shutdown") expect(await registering).toBeInstanceOf(Error);
    else expect(await registering).toBeUndefined();
  });
});

it("does not await manual tickets for fallback or positive-generation shim identity", async () => {
  const gate = registrationGate<string | undefined>(); let delay = false;
  const { core, clock } = await fixture({ birth: async () => {
    if (delay) { delay = false; return gate.promise; }
    return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  } });
  const fallback = await shim(core);
  const generated = core.peer();
  await core.request(generated, "ipc.hello", { client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: 4, pid: 3000,
    ppid: 55, vendor: "claude-code", vendor_session_id: "pending", owner_generation: 1, cwd: "/repo" });
  delay = true;
  const registering = hook(core, "pending"); await drainRegistrationMicrotasks();
  await expect(core.request(fallback, "whoami")).rejects.toThrow(/ambiguous|unknown/);
  await expect(core.request(generated, "whoami")).rejects.toThrow(/not registered/);
  expect(clock.timers.size).toBe(0);
  gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); await registering;
});

it("does not wait on a generated hook ticket for a manual shim", async () => {
  const gate = registrationGate<string | undefined>(); let delay = false;
  const { core, clock } = await fixture({ birth: async () => {
    if (delay) { delay = false; return gate.promise; }
    return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  } });
  const peer = await shim(core, "pending"); delay = true;
  const registering = hook(core, "pending", { owner_generation: 1 }); await drainRegistrationMicrotasks();
  await expect(core.request(peer, "whoami")).rejects.toThrow(/not registered/);
  expect(clock.timers.size).toBe(0);
  gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); await registering;
  await expect(core.request(peer, "whoami")).rejects.toThrow(/owner has changed/);
});

it("rejects queued registration and its waiter safely when shutdown precedes queue release", async () => {
  const gate = registrationGate<string | undefined>(); let delay = false;
  const { core, clock, close } = await fixture({ birth: async () => {
    if (delay) { delay = false; return gate.promise; }
    return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  } });
  const peer = await shim(core, "pending"); delay = true;
  const first = hook(core, "other").catch(error => error as unknown);
  const queued = hook(core, "pending").catch(error => error as unknown);
  await drainRegistrationMicrotasks();
  const identity = expect(core.request(peer, "whoami")).rejects.toMatchObject({ code: -32031 });
  await drainRegistrationMicrotasks(); await close(); await identity;
  expect(clock.timers.size).toBe(0); gate.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
  expect(await first).toMatchObject({ code: -32031 });
  expect(await queued).toMatchObject({ code: -32031 });
});

it("does not access a closed registry after delayed positive retirement evidence", async () => {
  const gate = registrationGate<boolean>(); const started = registrationGate<void>();
  const { core, adapter, close } = await fixture({ dbPath: await retirementHome() });
  await hook(core, "linux-v1:01234567-89ab-cdef-0123-456789abcdef:4");
  adapter.isEnded = async () => { started.resolve(); return gate.promise; };
  const registering = expect(hook(core, "pending")).rejects.toMatchObject({ code: -32031 });
  await started.promise; await close(); gate.resolve(true); await registering;
});

it.each(["disconnect", "shutdown"] as const)("does not install a registration waiter after %s during its initial birth probe", async action => {
  const registration = registrationGate<string | undefined>();
  const binding = registrationGate<string | undefined>();
  const bindingStarted = registrationGate<void>();
  let probes = 0;
  const { core, clock, close } = await fixture({ birth: async () => {
    probes++;
    if (probes === 2) return registration.promise;
    if (probes === 3) { bindingStarted.resolve(); return binding.promise; }
    return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  } });
  const peer = await shim(core, "pending");
  const registering = hook(core, "pending").then(() => undefined, error => error as unknown);
  await drainRegistrationMicrotasks();
  const identity = expect(core.request(peer, "whoami")).rejects.toThrow(action === "shutdown" ? /stopping/ : /connection closed/);
  await bindingStarted.promise;
  if (action === "shutdown") await close(); else core.disconnect(peer);
  binding.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); await identity;
  expect(clock.timers.size).toBe(0);
  registration.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
  if (action === "shutdown") expect(await registering).toMatchObject({ code: -32031 });
  else expect(await registering).toBeUndefined();
});

it.each(["disconnect", "shutdown"] as const)("does not swallow %s while ipc.hello waits for accepted registration", async action => {
  const registration = registrationGate<string | undefined>(); let delay = true;
  const { core, clock, close } = await fixture({ birth: async () => {
    if (delay) { delay = false; return registration.promise; }
    return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  } });
  const registering = hook(core, "pending").then(() => undefined, error => error as unknown);
  await drainRegistrationMicrotasks();
  const peer = core.peer();
  const hello = expect(core.request(peer, "ipc.hello", { client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: 4,
    pid: 3000, ppid: 55, vendor: "claude-code", vendor_session_id: "pending", cwd: "/repo" }))
    .rejects.toThrow(action === "shutdown" ? /stopping/ : /connection closed/);
  await drainRegistrationMicrotasks(); expect(clock.timers.size).toBe(1);
  if (action === "shutdown") await close(); else core.disconnect(peer);
  await hello; expect(clock.timers.size).toBe(0);
  registration.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
  if (action === "shutdown") expect(await registering).toMatchObject({ code: -32031 });
  else expect(await registering).toBeUndefined();
});

it("does not extend an accepted-registration wait to a matching ticket admitted later", async () => {
  const firstBirth = registrationGate<string | undefined>();
  const laterBirth = registrationGate<string | undefined>();
  const laterStarted = registrationGate<void>();
  let delay: "linux-v1:01234567-89ab-cdef-0123-456789abcdef:2" | "later" | undefined;
  const { core, clock } = await fixture({ birth: async () => {
    const selected = delay; delay = undefined;
    if (selected === "linux-v1:01234567-89ab-cdef-0123-456789abcdef:2") return firstBirth.promise;
    if (selected === "later") { laterStarted.resolve(); return laterBirth.promise; }
    return "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  } });
  const peer = await shim(core, "pending");
  delay = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:2";
  const first = hook(core, "pending");
  await drainRegistrationMicrotasks();
  const identity = core.request(peer, "whoami").then(value => ({ value }), error => ({ error: error as unknown }));
  let later: ReturnType<typeof hook> | undefined;
  try {
    await drainRegistrationMicrotasks();
    expect(clock.timers.size).toBe(1);
    later = hook(core, "pending");
    delay = "later";
    firstBirth.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
    await first; await laterStarted.promise; await drainRegistrationMicrotasks();
    // A faulty wait that joined the later ticket would expire here. The accepted
    // snapshot must already have allowed identity while that later probe is held.
    await clock.advance(250);
    const result = await identity;
    expect("value" in result).toBe(true);
    if (!("value" in result)) throw result.error;
    expect(Identity.parse(result.value).session.vendor_session_id).toBe("pending");
    expect(clock.timers.size).toBe(0);
  } finally {
    firstBirth.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1"); laterBirth.resolve("linux-v1:01234567-89ab-cdef-0123-456789abcdef:1");
    await first; await later; await identity;
  }
});


it("keeps offline project shorthand and selects peers only when the hub first accepts it", async () => {
  const { core, transport, hub } = await fixture();
  const sender = await hook(core, "project-sender", { project_key: "same" });
  transport.disconnect();
  expect(await send(core, sender.peer, "@project")).toMatchObject({ status: "queued" });
  const queued = core.registry.outbox().find(entry => entry.method === "message.send");
  expect(queued).toBeDefined();
  expect(JSON.parse(queued!.params).message.to).toEqual(["@project"]);
  const external = hub.connect("later");
  const late = Results["session.upsert"].parse(external.request("session.upsert", Methods["session.upsert"].parse({ op: "register", reg_id: "register-late",
    session: { host: "later", name: "late", vendor: "other", project_key: "same" } }))).session;
  await transport.reconnect();
  const inbox = Results["inbox.list"].parse(external.request("inbox.list", { session_id: late.id }));
  expect(inbox.headers).toHaveLength(1);
  expect(core.registry.outbox()).toHaveLength(0);
  expect(transport.calls.filter(call => call.method === "message.send")).toHaveLength(1);
});

it("retains the same blocked project entry and replay key after an old hub rejects the syntax", async () => {
  const { core, transport } = await fixture();
  const sender = await hook(core, "project-blocked", { project_key: "same" });
  transport.disconnect();
  await send(core, sender.peer, "@project");
  const queued = core.registry.outbox().find(entry => entry.method === "message.send");
  const request = transport.request.bind(transport);
  transport.request = async (method, params) => {
    if (method === "message.send") throw new RpcError(-32602, "old hub rejects @project");
    return request(method, params);
  };
  await transport.reconnect();
  expect(core.registry.outbox().find(entry => entry.id === queued?.id)).toMatchObject({ params: queued?.params, error: expect.any(String) });
  transport.request = request;
  await core.flush();
  expect(core.registry.outbox().find(entry => entry.id === queued?.id)).toMatchObject({ params: queued?.params, error: expect.any(String) });
});

it.each([undefined, 3, 5])("rejects incompatible Claude hello contract %s before creating authority", async runtime => {
  const { core } = await fixture();
  await expect(hook(core, "old-runtime", { runtime_contract: runtime })).rejects.toThrow("Incompatible Claude runtime contract");
  expect(core.registry.all()).toHaveLength(0);
});

it("does not retire legacy owners on incomparable birth or adopt them in the same live PID", async () => {
  const { core } = await fixture({ alive: false, exists: () => true });
  const initial = await hook(core, "legacy-upgrade");
  const record = core.registry.all()[0]; if (!record) throw new Error("missing record");
  record.processStartedAt = "Tue Nov 10 07:01:09 2026"; core.registry.save(record);
  await core.sweep();
  expect(core.registry.get(record.key)?.session.state).toBe("active");
  await expect(hook(core, "legacy-upgrade")).rejects.toThrow("new OS process");
  expect(core.registry.get(record.key)?.session.id).toBe(initial.session?.id);
});

it.each([undefined, 1])("adopts a unique dead legacy predecessor retaining topics/history for generation %s", async generation => {
  let dead = false;
  const { core } = await fixture({ exists: pid => pid === 55 && dead ? false : true,
    birth: async pid => pid === 55 && dead ? undefined : "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1" });
  const first = await hook(core, "legacy-resume");
  await core.request(first.peer, "topic.join", { name: "retained-topic" });
  await core.request(first.peer, "session.upsert", { op: "update", session: { name: "retained-name", role: "developer" } });
  const record = core.registry.all()[0]; if (!record) throw new Error("missing record");
  record.processStartedAt = "Tue Nov 10 07:01:09 2026"; record.acked = 7; core.registry.save(record);
  dead = true;
  const next = await hook(core, "legacy-resume", { ppid: 56, owner_generation: generation });
  const who = Identity.parse(await core.request(next.peer, "whoami"));
  expect(who.session.id).toBe(first.session?.id); expect(who.session.name).toBe("retained-name");
  expect(who.topics.map(topic => topic.name)).toContain("retained-topic");
  expect(core.registry.all()).toHaveLength(1); expect(core.registry.all()[0]?.acked).toBe(7);
});

it.each(["pid", "birth", "both"])("skips inbox traversal when a pending owner lacks %s evidence", async missing => {
  const { core, transport, hub, attempts, clock } = await fixture();
  const recipient = await hook(core, "missing-owner-evidence");
  const sender = await hook(core, "verified-sender", { ppid: 57 });
  const record = core.registry.all().find(item => item.session.vendor_session_id === "missing-owner-evidence");
  if (!record || !recipient.session) throw new Error("missing recipient");
  if (missing !== "birth") delete record.pid;
  if (missing !== "pid") delete record.processStartedAt;
  core.registry.save(record);
  transport.calls.length = 0;

  await send(core, sender.peer, recipient.session.handle);
  await clock.advance(0);

  expect(attempts).toHaveLength(0);
  expect(core.registry.pending(recipient.session.id)).toHaveLength(1);
  expect(core.registry.get(record.key)).toMatchObject({ acked: record.acked });
  expect(core.registry.get(record.key)?.lastWake).toBe(record.lastWake);
  expect(hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
  expect(transport.calls.filter(call => call.method === "inbox.list")).toEqual([]);
});

it("keeps inbox traversal and native delivery for a verified pending owner", async () => {
  const { core, transport, hub, attempts, clock } = await fixture();
  const recipient = await hook(core, "verified-recipient");
  const sender = await hook(core, "verified-sender", { ppid: 57 });
  if (!recipient.session) throw new Error("missing recipient");
  transport.calls.length = 0;

  await send(core, sender.peer, recipient.session.handle);
  await clock.advance(0);

  expect(transport.calls.filter(call => call.method === "inbox.list")).toHaveLength(1);
  expect(attempts).toHaveLength(1);
  expect(core.registry.pending(recipient.session.id)).toEqual([]);
  expect(core.registry.byId(recipient.session.id)?.acked).toBe(1);
  expect(hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
});

it("retains unread native work for an unverified legacy owner until safe new-process adoption", async () => {
  let dead = false;
  const { core, attempts, clock } = await fixture({ exists: pid => pid === 55 && dead ? false : true,
    birth: async pid => pid === 55 && dead ? undefined : "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1" });
  const recipient = await hook(core, "native-legacy");
  const sender = await hook(core, "native-sender", { ppid: 57 });
  const record = core.registry.all().find(item => item.session.vendor_session_id === "native-legacy");
  if (!record || !recipient.session) throw new Error("missing recipient");
  record.processStartedAt = "Tue Nov 10 07:01:09 2026"; core.registry.save(record);
  await send(core, sender.peer, recipient.session.handle, "private pending body");
  await clock.advance(30_000);
  expect(attempts).toHaveLength(0);
  expect(core.registry.pending(recipient.session.id)).toHaveLength(1);
  dead = true;
  const resumed = await hook(core, "native-legacy", { ppid: 56 });
  expect(resumed.session?.id).toBe(recipient.session.id);
  await clock.advance(30_000);
  for (let i = 0; i < 80; i++) await Promise.resolve();
  expect(attempts).toHaveLength(1);
  // Socket write is not a read receipt; the body remains unread on the hub.
  expect(Results["inbox.list"].parse(await core.request(resumed.peer, "inbox.list", { unread_only: true })).headers).toHaveLength(1);
});

it("rejects a native continuation if generation changes during the final birth probe", async () => {
  let pause = false; let entered!: () => void; let release!: (birth: string) => void;
  const probing = new Promise<void>(resolve => { entered = resolve; });
  const birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  const { core, attempts, clock } = await fixture({ birth: async pid => {
    if (pause && pid === 55) { pause = false; entered(); return new Promise<string>(resolve => { release = resolve; }); }
    return birth;
  } });
  const recipient = await hook(core, "native-generation", { owner_generation: 1 });
  const sender = await hook(core, "generation-sender", { ppid: 57 });
  if (!recipient.session) throw new Error("missing recipient");
  pause = true;
  await send(core, sender.peer, recipient.session.handle);
  await clock.advance(30_000); await probing;
  await hook(core, "native-generation", { owner_generation: 2 });
  release(birth);
  // Let only the old continuation drain, without running the newly scheduled wake.
  for (let i = 0; i < 20; i++) await Promise.resolve();
  expect(attempts).toHaveLength(0);
  expect(core.registry.pending(recipient.session.id)).toHaveLength(1);
});

it("recovers unread backlog under a verified Claude refresh after discarding the old generation page", async () => {
  const { core, transport, hub } = await fixture();
  const first = await hook(core, "refresh-during-page", { owner_generation: 1 });
  if (!first.session || !transport.peer) throw new Error("missing fixture registration");
  transport.capabilities = ["resync-page-v1"];
  transport.dropDeliver = true;
  transport.peer.request("message.send", { session_id: first.session.id, idempotency_key: "refresh-page-message",
    message: { from: "", to: [first.session.handle], body: "retained unread" } });
  let releaseOld!: () => void;
  let releaseCurrent!: () => void;
  let enteredOld!: () => void;
  let enteredCurrent!: () => void;
  const oldEntered = new Promise<void>(resolve => { enteredOld = resolve; });
  const currentEntered = new Promise<void>(resolve => { enteredCurrent = resolve; });
  const oldHeld = new Promise<void>(resolve => { releaseOld = resolve; });
  const currentHeld = new Promise<void>(resolve => { releaseCurrent = resolve; });
  let pages = 0;
  transport.afterRequest = async method => {
    if (method !== "deliveries.resync.page") return;
    pages++;
    if (pages === 1) { enteredOld(); await oldHeld; }
    if (pages === 2) { enteredCurrent(); await currentHeld; }
  };
  const sync = core.synchronize();
  await oldEntered;
  await hook(core, "refresh-during-page", { owner_generation: 2 });
  releaseOld();
  // A fixed implementation queues the fresh authorized pass; the old one finishes
  // with no second request. Promise.race avoids using a timeout as the regression.
  const outcome = await Promise.race([currentEntered.then(() => "fresh"), sync.then(() => "finished")]);
  try {
    expect(outcome).toBe("fresh");
    expect(core.registry.pending(first.session.id)).toEqual([]);
  } finally { releaseCurrent(); await sync; }
  expect(pages).toBe(2);
  expect(core.registry.pending(first.session.id)).toHaveLength(1);
  expect(core.registry.byId(first.session.id)).toMatchObject({ ownerGeneration: 2, acked: 0 });
  expect(hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
});
it.each(["active", "ended", "replaced", "dnd"])("rearms duplicate-only refresh recovery only for the current eligible owner: %s", async mode => {
  const { core, transport, hub, clock, attempts } = await fixture();
  const first = await hook(core, "duplicate-refresh", { owner_generation: 1 });
  if (!first.session || !transport.peer) throw new Error("missing fixture registration");
  transport.capabilities = ["resync-page-v1"];
  await send(core, first.peer, first.session.handle, "already retained locally");
  expect(core.registry.pending(first.session.id)).toHaveLength(1);
  expect(clock.timers.size).toBe(1);
  let releaseOld!: () => void; let releaseFresh!: () => void;
  let oldEntered!: () => void; let freshEntered!: () => void;
  const oldReady = new Promise<void>(resolve => { oldEntered = resolve; });
  const freshReady = new Promise<void>(resolve => { freshEntered = resolve; });
  const oldHeld = new Promise<void>(resolve => { releaseOld = resolve; });
  const freshHeld = new Promise<void>(resolve => { releaseFresh = resolve; });
  let pages = 0;
  transport.afterRequest = async method => {
    if (method !== "deliveries.resync.page") return;
    pages++;
    if (pages === 1) { oldEntered(); await oldHeld; }
    if (pages === 2) { freshEntered(); await freshHeld; }
  };
  const sync = core.synchronize(); await oldReady;
  const refreshed = await hook(core, "duplicate-refresh", { owner_generation: 2 });
  expect(clock.timers.size).toBe(0);
  releaseOld(); await freshReady;
  try {
    if (mode === "ended") await core.request(refreshed.peer, "session.gone", {});
    if (mode === "replaced") await hook(core, "replacement-conversation", { owner_generation: 3 });
    if (mode === "dnd") await core.request(refreshed.peer, "session.upsert", { op: "update", session: { wake: "off" } });
    expect(core.registry.byId(first.session.id)?.acked).toBe(0);
    expect(attempts).toHaveLength(0);
  } finally { releaseFresh(); await sync; }
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await clock.advance(0);
  expect(attempts).toHaveLength(mode === "active" ? 1 : 0);
  if (mode === "active") expect(core.registry.byId(first.session.id)?.ownerGeneration).toBe(2);
  expect(hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
  expect(transport.calls.filter(call => call.method === "receipt.mark")).toEqual([]);
  await clock.advance(30_000);
  expect(attempts).toHaveLength(mode === "active" ? 1 : 0);
});

it("round-robins startup reincarnation recovery before a large owner's second page", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kom-startup-fairness-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const hub = createConformanceHarness(); cleanup.push(async () => hub.close());
  const dbPath = join(directory, "state.db");
  const first = await fixture({ hub, dbPath });
  const large = await hook(first.core, "large-backlog", { owner_generation: 1 });
  const small = await hook(first.core, "small-backlog", { owner_generation: 1, ppid: 56 });
  if (!large.session || !small.session || !first.transport.peer) throw new Error("missing startup owners");
  for (let i = 0; i < 33; i++) first.transport.peer.request("message.send", {
    session_id: large.session.id, idempotency_key: `large-startup-${i}`,
    message: { from: "", to: [large.session.handle], body: "large backlog" },
  });
  first.transport.peer.request("message.send", { session_id: large.session.id, idempotency_key: "small-startup-message",
    message: { from: "", to: [small.session.handle], body: "small backlog" } });
  await first.close();
  const restarted = await fixture({ hub, dbPath, online: false });
  restarted.transport.capabilities = ["resync-page-v1"];
  restarted.transport.dropDeliver = true;
  await restarted.transport.reconnect();
  const pages = restarted.transport.calls.filter(call => call.method === "deliveries.resync.page")
    .map(call => z.object({ session_id: z.string(), after: z.number() }).parse(call.params));
  expect(pages.slice(0, 2)).toEqual([
    { session_id: large.session.id, after: 0 }, { session_id: small.session.id, after: 0 },
  ]);
  expect(restarted.core.registry.pending(large.session.id)).toHaveLength(33);
  expect(restarted.core.registry.pending(small.session.id)).toHaveLength(1);
  expect(hub.db.prepare("SELECT state,count(*) AS n FROM deliveries GROUP BY state").all()).toEqual([{ state: "unread", n: 34 }]);
});

it("rolls back a partially inserted recovery page before wake, then safely replays it", async () => {
  const { core, transport, hub, clock, attempts } = await fixture();
  const recipient = await hook(core, "page-rollback", { owner_generation: 1 });
  if (!recipient.session || !transport.peer) throw new Error("missing rollback fixture registration");
  transport.capabilities = ["resync-page-v1"];
  transport.dropDeliver = true;
  for (const key of ["rollback-first", "rollback-second"]) transport.peer.request("message.send", {
    session_id: recipient.session.id, idempotency_key: key,
    message: { from: "", to: [recipient.session.handle], body: "rollback fixture body" },
  });
  core.registry.db.exec(`CREATE TRIGGER fail_second_recovery_row BEFORE INSERT ON deliveries
    WHEN NEW.seq = 2 BEGIN SELECT RAISE(ABORT, 'injected recovery storage failure'); END`);
  await expect(core.synchronize()).rejects.toThrow("injected recovery storage failure");
  expect(core.registry.pending(recipient.session.id)).toEqual([]);
  expect(core.registry.byId(recipient.session.id)?.acked).toBe(0);
  await clock.advance(30_000);
  expect(attempts).toEqual([]);
  expect(clock.timers.size).toBe(0);
  core.registry.db.exec("DROP TRIGGER fail_second_recovery_row");
  await core.synchronize();
  expect(core.registry.pending(recipient.session.id).map(row => row.seq)).toEqual([1, 2]);
  expect(core.registry.byId(recipient.session.id)?.acked).toBe(0);
  await clock.advance(0);
  expect(attempts).toHaveLength(1);
  expect(hub.db.prepare("SELECT state, count(*) AS n FROM deliveries GROUP BY state").all())
    .toEqual([{ state: "unread", n: 2 }]);
  expect(transport.calls.filter(call => call.method === "receipt.mark")).toEqual([]);
});

it("preserves concurrent registration, DND and delivery state when superseding after a predecessor probe", async () => {
  let pause = false;
  let entered: () => void = () => {};
  let release: (value: string) => void = () => {};
  const probing = new Promise<void>(resolve => { entered = resolve; });
  const birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  const { core, transport } = await fixture({ online: false, birth: async pid => {
    if (pause && pid === 66) { pause = false; entered(); return new Promise<string>(resolve => { release = resolve; }); }
    return birth;
  } });
  const active = await hook(core, "superseded-current", { ppid: 55, owner_generation: 1 });
  const previous = await hook(core, "predecessor-probe", { ppid: 66, owner_generation: 1 });
  expect(core.registry.get(active.peer.key!)?.session.id).toBeUndefined();
  pause = true;
  const replacement = hook(core, "predecessor-probe", { ppid: 55, owner_generation: 2 });
  await probing;
  await transport.reconnect();
  const registered = core.registry.get(active.peer.key!);
  if (!registered?.session.id) throw new Error("missing registered owner");
  await core.request(await cli(core), "session.dnd", { session: registered.session.id, wake: "off" });
  const sent = await send(core, previous.peer, registered.session.handle!);
  if (sent.status !== "sent") throw new Error("expected online send");
  await core.request(active.peer, "receipt.mark", { ids: [sent.id], state: "read" });
  const current = core.registry.get(registered.key);
  expect(current?.acked).toBeGreaterThan(0);
  expect(current?.session.wake).toBe("off");
  release(birth);
  await replacement;
  const retired = core.registry.get(registered.key);
  expect(retired?.session).toMatchObject({ id: registered.session.id, wake: "off", state: "gone" });
  expect(retired?.acked).toBe(current?.acked);
  expect(retired?.goneReason).toBe("superseded");
  expect(transport.calls.filter(call => call.method === "session.gone")).toContainEqual({
    method: "session.gone", params: expect.objectContaining({ session_id: registered.session.id }),
  });
});

it("rejects a predecessor retired during its probe without superseding the current conversation", async () => {
  let pause = false;
  let entered: () => void = () => {};
  let release: () => void = () => {};
  const probing = new Promise<void>(resolve => { entered = resolve; });
  const birth = "linux-v1:01234567-89ab-cdef-0123-456789abcdef:1";
  const { core } = await fixture({ exists: () => false, birth: async pid => {
    if (pause && pid === 66) { pause = false; entered(); return new Promise<undefined>(resolve => { release = () => resolve(undefined); }); }
    return birth;
  } });
  const active = await hook(core, "still-current", { ppid: 55, owner_generation: 1 });
  const prior = await hook(core, "retired-predecessor", { ppid: 66, owner_generation: 1 });
  pause = true;
  const registering = hook(core, "retired-predecessor", { ppid: 55, owner_generation: 2 });
  const rejected = expect(registering).rejects.toThrow("owner changed during predecessor probe");
  await probing;
  await core.request(prior.peer, "session.gone", {});
  release();
  await rejected;
  expect(core.registry.get(active.peer.key!)?.session.state).toBe("active");
  expect(core.registry.get(prior.peer.key!)?.session.state).toBe("gone");
});

it.each(["whoami", "disconnect", "early disconnect"])("settles one durable cold Claude registration on %s", async mode => {
  const { core, transport } = await fixture();
  const peer = core.peer();
  const hello = core.request(peer, "ipc.hello", { client: "hook", protocol_version: 1, runtime_contract: 4,
    pid: 1000, ppid: 55, vendor: "claude-code", vendor_session_id: "cold", cwd: "/repo", hook_event: "SessionStart" });
  if (mode === "early disconnect") core.disconnect(peer);
  const result = await hello;
  if (mode !== "early disconnect") {
    expect(result).toEqual({ bound: true, pending: true });
    expect(core.registry.outbox().map(entry => entry.method)).toEqual(["session.upsert"]);
    expect(transport.calls).toHaveLength(0);
    if (mode === "whoami") {
      expect(Identity.parse(await core.request(peer, "whoami", {})).session.vendor_session_id).toBe("cold");
    }
    core.disconnect(peer);
  }
  await expect.poll(() => core.registry.outbox().length).toBe(0);
  expect(transport.calls.filter(call => call.method === "session.upsert")).toHaveLength(1);
  expect(core.registry.all()[0]?.session.id).toBeTruthy();
});
