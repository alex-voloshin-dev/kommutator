import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { startDaemon, processStart, RpcError, type HubTransport } from "@kommutator/agentd";
import { createConformanceHarness, RemoteRpcError } from "@kommutator/hub/testing";
import { Methods, RegisteredSession, Results } from "@kommutator/protocol";
import { z } from "zod";
import { runHook } from "../src/hooks.js";
import { activeClaudeRegistration, forgetClaudeRegistration } from "../src/plugin-context.js";
import { readHookObservations } from "../src/hook-observations.js";
import { IpcClient, type Hello } from "../src/ipc-client.js";
import { ClaudePluginClient } from "../src/claude.js";
import type { HelloObserver } from "@kommutator/agentd/hello-observer";
import { FixtureHelloTrace, instrumentHelloFixture, COLD_HELLO_COVERAGE } from "./fixture-hello-trace.js";
import { FixtureRpcTrace } from "./fixture-rpc-trace.js";
import { tracedHookFixture } from "./fixture-hook-trace.js";
import { pluginConflicts } from "../src/plugin-conflicts.js";

// Keep this synthetic fixture away from the operator's installed vendor settings.
const sandbox = vi.hoisted(() => ({ home: "", helloObserver: undefined as HelloObserver | undefined }));
vi.mock("../src/ipc-client.js", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/ipc-client.js")>();
  return { ...actual, IpcClient: class extends actual.IpcClient {
    constructor(options: ConstructorParameters<typeof actual.IpcClient>[0]) {
      super({ ...options, ...(sandbox.helloObserver ? { helloObserver: sandbox.helloObserver } : {}) });
    }
  } };
});
vi.mock("node:os", async importOriginal => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: () => sandbox.home || actual.tmpdir() };
});
vi.mock("../src/plugin-conflicts.js", async importOriginal => ({
  ...await importOriginal<typeof import("../src/plugin-conflicts.js")>(), pluginConflicts: vi.fn(async () => []),
}));
const cleanup: Array<() => Promise<void>> = [];
let trace: FixtureRpcTrace;
let helloTrace: FixtureHelloTrace;
let observationHome: string | undefined;
function diagnosticTest<Args extends unknown[]>(body: (...args: Args) => Promise<void>) {
  return async (...args: Args) => {
    // Both traces describe this process and use the same monotonic zero.
    const now = () => performance.now();
    const origin = now();
    trace = new FixtureRpcTrace(now, origin);
    helloTrace = new FixtureHelloTrace(now, 256, origin);
    sandbox.helloObserver = helloTrace.observer;
    observationHome = undefined;
    const call = IpcClient.prototype.call;
    // Wrap directly: a spy would retain every argument/result outside the bounded trace.
    IpcClient.prototype.call = function(method, params) {
      return trace.call("client", method, () => call.call(this, method, params));
    };
    await tracedHookFixture(trace, () => observationHome, () => body(...args), async () => {
      try {
        for (const close of cleanup.splice(0).reverse()) await close();
      } finally {
        IpcClient.prototype.call = call;
        sandbox.helloObserver = undefined;
        vi.restoreAllMocks(); vi.unstubAllEnvs();
      }
    }, undefined, () => helloTrace.snapshot());
  };
}

async function fixture() {
  const home = await mkdtemp(join(tmpdir(), "kom-hook-activity-cwd-"));
  sandbox.home = home;
  observationHome = home;
  vi.mocked(pluginConflicts).mockResolvedValue([]);
  cleanup.push(() => rm(home, { recursive: true, force: true }));
  const repoA = join(home, "repo-a"), worktreeB = join(home, "worktree-b");
  await mkdir(repoA); await mkdir(worktreeB);
  vi.stubEnv("KOM_HOME", home);
  vi.stubEnv("KOM_PLUGIN_PROFILE", "claude-code");
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "fixture-conversation");
  vi.stubEnv("CLAUDE_CODE_MESSAGING_SOCKET", "");
  vi.stubEnv("CLAUDE_CODE_MESSAGING_TOKEN", "");
  vi.stubEnv("KOM_CLAUDE_INBOUND_POLICY", "");
  vi.stubEnv("KOM_PROJECT", "fixture-project");
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(home, ".claude"));
  const output: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk, encoding, callback) => {
    output.push(String(chunk));
    if (typeof encoding === "function") encoding(); else callback?.();
    return true;
  });
  const hub = createConformanceHarness();
  cleanup.push(async () => hub.close());
  const remote = hub.connect("fixture-host");
  const methods: string[] = [];
  const transport: HubTransport = { connected: true, start() {}, async close() { remote.disconnect(); },
    async request(method, params) {
      methods.push(method);
      try { return await trace.call("hub", method, async () => remote.request(method, params)); }
      catch (error) { if (error instanceof RemoteRpcError) throw new RpcError(error.code, error.message); throw error; }
    },
  };
  const daemon = await startDaemon({ home, transport, helloObserver: helloTrace.observer,
    processStart: pid => helloTrace.async("process-birth", () => processStart(pid)), project: "fixture-project",
    config: { host: "fixture-host", hub: "http://localhost:8787", key: "synthetic-hook-cwd-key" } });
  cleanup.push(() => daemon.close());
  const restorePhases = instrumentHelloFixture(daemon.core, helloTrace);
  cleanup.push(async () => restorePhases());
  const requests = vi.spyOn(daemon.core, "request");
  await runHook("SessionStart", [], { payload: { session_id: "fixture-conversation", cwd: repoA } });
  expect(await readHookObservations("fixture-conversation", home)).toMatchObject([{ event: "SessionStart", outcome: "success" }]);
  expect(helloTrace.snapshot(COLD_HELLO_COVERAGE).coverage).toMatchObject({ complete: true, mismatched: [] });
  const active = await activeClaudeRegistration(process.ppid, "fixture-conversation");
  expect(active.hello.cwd).toBe(repoA);
  const rpc = (hello: Hello) => {
    const client = new IpcClient({ endpoint: daemon.paths.ipc, lazyStart: false, retries: 0, timeoutMs: 500, hello: () => hello });
    cleanup.push(async () => client.close());
    return client;
  };
  const claude = new ClaudePluginClient({
    resolve: () => activeClaudeRegistration(process.ppid, "fixture-conversation"),
    prepare: async () => {},
    shim: observed => rpc({ ...observed, client: "shim", pid: process.pid }), hook: rpc,
  });
  cleanup.push(async () => claude.close());
  const identity = z.object({ session: RegisteredSession }).parse(await claude.call("whoami"));
  const sender = Results["session.upsert"].parse(remote.request("session.upsert", {
    op: "register", reg_id: "fixture-sender", session: { host: "fixture-host", name: "sender", vendor: "other" },
  })).session;
  remote.request("message.send", { session_id: sender.id, idempotency_key: "fixture-message",
    message: { from: "", to: [identity.session.handle], body: "synthetic unread hook message" } });
  methods.length = 0;
  requests.mockClear();
  return { home, repoA, worktreeB, output, hub, daemon, active, claude, rpc, identity, methods, requests };
}

it.each([
  { mode: "matching", event: "PostToolUse" }, { mode: "activity-worktree", event: "PostToolUse" },
  { mode: "absent", event: "PostToolUse" }, { mode: "activity-worktree", event: "UserPromptSubmit" },
  { mode: "activity-worktree", event: "Stop" },
])("keeps recorded owner context for a $mode $event cwd", diagnosticTest(async ({ mode, event }: { mode: string; event: string }) => {
  const f = await fixture();
  await runHook(event, [], { payload: { session_id: "fixture-conversation",
    ...(mode !== "absent" ? { cwd: mode === "matching" ? f.repoA : f.worktreeB } : {}) } });
  // The real MCP-side wrapper still binds the recorded owner and does not retarget it.
  expect(await f.claude.call("whoami")).toMatchObject({ session: { id: f.identity.session.id, cwd: f.repoA } });
  expect(f.daemon.core.registry.all()).toHaveLength(1);
  const observations = await readHookObservations("fixture-conversation", f.home);
  const hello = f.requests.mock.calls.filter(([, method]) => method === "ipc.hello")
    .map(([, , params]) => Methods["ipc.hello"].parse(params)).find(hello => hello.client === "hook");
  expect(hello).toMatchObject({ cwd: f.repoA, pid: process.pid, ppid: process.ppid,
    owner_generation: f.active.hello.owner_generation, vendor_session_id: "fixture-conversation" });
  expect(await activeClaudeRegistration(process.ppid)).toEqual(f.active);
  expect(f.methods).not.toContain("session.upsert");
  expect(observations).toMatchObject([{ event, outcome: "success" }]);
  expect(f.output.join("")).toContain("synthetic unread hook message");
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "read" }]);
}));

it("preserves fresh policy and explicit project assertions while projecting only cwd", diagnosticTest(async () => {
  const f = await fixture();
  vi.stubEnv("CLAUDE_CODE_MESSAGING_SOCKET", join(f.home, "fresh-synthetic.sock"));
  vi.stubEnv("CLAUDE_CODE_MESSAGING_TOKEN", "fresh-synthetic-token");
  vi.stubEnv("KOM_CLAUDE_INBOUND_POLICY", "hold");
  vi.stubEnv("KOM_PROJECT", "conflicting-project");
  await runHook("PostToolUse", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB, permission_mode: "manual" } });
  const hello = f.requests.mock.calls.filter(([, method]) => method === "ipc.hello")
    .map(([, , params]) => Methods["ipc.hello"].parse(params)).find(hello => hello.client === "hook");
  expect(hello).toMatchObject({ cwd: f.repoA, pid: process.pid, ppid: process.ppid, project_key: "conflicting-project",
    endpoint: join(f.home, "fresh-synthetic.sock"), token: "fresh-synthetic-token", inbound_policy: "hold", permission_mode: "manual" });
  expect(await readHookObservations("fixture-conversation", f.home)).toMatchObject([
    { outcome: "failed", phase: "ipc-hello", reason: "registration-rejected" },
  ]);
  expect(f.methods).not.toContain("inbox.list");
  expect(f.output).toEqual([]);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
}));

it("keeps real integration-conflict inspection at the activity cwd", diagnosticTest(async () => {
  const f = await fixture();
  const actual = await vi.importActual<typeof import("../src/plugin-conflicts.js")>("../src/plugin-conflicts.js");
  vi.mocked(pluginConflicts).mockImplementation(actual.pluginConflicts);
  await writeFile(join(f.worktreeB, ".mcp.json"), JSON.stringify({ mcpServers: { kommutator: { command: "kom", args: ["mcp"] } } }));
  await runHook("PostToolUse", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB } });
  expect(await readHookObservations("fixture-conversation", f.home)).toMatchObject([{ outcome: "conflict" }]);
  expect(f.requests).not.toHaveBeenCalled();
  expect(f.output).toEqual([]);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
}));

it("applies fresh activity policy while retaining the registered owner cwd", diagnosticTest(async () => {
  const f = await fixture();
  const endpoint = join(f.home, "fresh-synthetic.sock");
  vi.stubEnv("CLAUDE_CODE_MESSAGING_SOCKET", endpoint);
  vi.stubEnv("CLAUDE_CODE_MESSAGING_TOKEN", "fresh-synthetic-token");
  vi.stubEnv("KOM_CLAUDE_INBOUND_POLICY", "hold");
  await runHook("PostToolUse", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB, permission_mode: "manual" } });

  expect(await readHookObservations("fixture-conversation", f.home)).toMatchObject([{ outcome: "success" }]);
  expect(f.daemon.core.registry.all()).toHaveLength(1);
  expect(f.daemon.core.registry.byId(f.identity.session.id)).toMatchObject({
    session: { id: f.identity.session.id, cwd: f.repoA, project_key: f.identity.session.project_key },
    endpoint, token: "fresh-synthetic-token", inboundPolicy: "hold", permissionMode: "manual",
  });
  expect(await activeClaudeRegistration(process.ppid)).toEqual(f.active);
  expect(f.output.join("")).toContain("synthetic unread hook message");
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "read" }]);
}));

it("keeps conflicting SessionStart cwd rejected", diagnosticTest(async () => {
  const f = await fixture();
  await runHook("SessionStart", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB } });
  expect(await readHookObservations("fixture-conversation", f.home)).toMatchObject([
    { outcome: "identity-unavailable", phase: "authority", reason: "unexpected" },
  ]);
  expect(f.requests).not.toHaveBeenCalled();
  expect(await activeClaudeRegistration(process.ppid)).toEqual(f.active);
  expect(f.daemon.core.registry.all()).toHaveLength(1);
  expect(f.daemon.core.registry.all()[0]?.session.cwd).toBe(f.repoA);
}));

it.each([false, true])("uses captured SessionEnd cwd without retiring a newer generation: %s", diagnosticTest(async (newer: boolean) => {
  const f = await fixture();
  await forgetClaudeRegistration("fixture-conversation", process.ppid, f.active);
  if (newer) await runHook("SessionStart", [], { payload: { session_id: "fixture-conversation", cwd: f.repoA } });
  f.requests.mockClear();
  await runHook("SessionEnd", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB }, retired: f.active });
  const hello = f.requests.mock.calls.filter(([, method]) => method === "ipc.hello")
    .map(([, , params]) => Methods["ipc.hello"].parse(params)).find(hello => hello.client === "hook");
  expect(hello).toMatchObject({ cwd: f.repoA, owner_generation: f.active.hello.owner_generation });
  expect(await readHookObservations("fixture-conversation", f.home)).toMatchObject([
    { outcome: "retired-locally", phase: "ipc-hello", reason: "registration-rejected" },
  ]);
  const record = f.daemon.core.registry.all()[0];
  if (newer) {
    expect(record?.session.state).not.toBe("gone");
    expect(record?.ownerGeneration).toBe((f.active.hello.owner_generation ?? 0) + 1);
    expect((await activeClaudeRegistration(process.ppid)).hello.owner_generation).toBe(record?.ownerGeneration);
    expect(f.hub.db.prepare("SELECT state FROM sessions WHERE id = ?").get(f.identity.session.id)).toEqual({ state: "active" });
  } else {
    expect(record?.session.state).toBe("gone");
    // Compatibility preflight can reconcile retirement; inspect the actual remote state.
    expect(f.methods.filter(method => method === "session.gone")).toHaveLength(1);
    expect(f.daemon.core.registry.outbox()).toEqual([]);
    expect(f.hub.db.prepare("SELECT state FROM sessions WHERE id = ?").get(f.identity.session.id)).toEqual({ state: "gone" });
  }
  expect(f.output).toEqual([]);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
}));

it("resolves and retires SessionEnd authority before projecting its registered cwd", diagnosticTest(async () => {
  const f = await fixture();
  await runHook("SessionEnd", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB } });
  const hello = f.requests.mock.calls.filter(([, method]) => method === "ipc.hello")
    .map(([, , params]) => Methods["ipc.hello"].parse(params)).find(hello => hello.client === "hook");
  expect(hello).toMatchObject({ cwd: f.repoA, owner_generation: f.active.hello.owner_generation });
  await expect(activeClaudeRegistration(process.ppid)).rejects.toThrow();
  expect(f.daemon.core.registry.byId(f.identity.session.id)?.session.state).toBe("gone");
  expect(f.hub.db.prepare("SELECT state FROM sessions WHERE id = ?").get(f.identity.session.id)).toEqual({ state: "gone" });
  expect(f.output).toEqual([]);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
}));

it("does not use an ended authority as fallback for an activity cwd", diagnosticTest(async () => {
  const f = await fixture();
  await forgetClaudeRegistration("fixture-conversation", process.ppid, f.active);
  await runHook("PostToolUse", [], { payload: { session_id: "fixture-conversation", cwd: f.worktreeB } });
  expect(await readHookObservations("fixture-conversation", f.home)).toMatchObject([
    { outcome: "identity-unavailable", phase: "authority", reason: "unexpected" },
  ]);
  expect(f.requests).not.toHaveBeenCalled();
  expect(f.output).toEqual([]);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
}));

it.each(["manual", "codex"])("does not project Claude authority into %s activity hellos", diagnosticTest(async (mode: string) => {
  const f = await fixture();
  vi.stubEnv("KOM_PLUGIN_PROFILE", mode === "manual" ? "" : "codex");
  await runHook("PostToolUse", mode === "codex" ? ["--vendor", "codex"] : [],
    { payload: { session_id: "fixture-conversation", cwd: f.worktreeB } });
  const hello = f.requests.mock.calls.filter(([, method]) => method === "ipc.hello")
    .map(([, , params]) => Methods["ipc.hello"].parse(params)).find(hello => hello.client === "hook");
  expect(hello).toMatchObject({ cwd: f.worktreeB, vendor: mode === "codex" ? "codex" : "claude-code" });
  expect(hello).not.toHaveProperty("owner_generation");
}));

it("rejects a wrong conversation and a stale generation without serving unread headers", diagnosticTest(async () => {
  const f = await fixture();
  await runHook("PostToolUse", [], { payload: { session_id: "wrong-conversation", cwd: f.worktreeB } });
  expect(await readHookObservations("wrong-conversation", f.home)).toMatchObject([
    { outcome: "identity-unavailable" },
  ]);
  expect(f.methods).not.toContain("inbox.list");
  await runHook("SessionStart", [], { payload: { session_id: "fixture-conversation", cwd: f.repoA } });
  const next = await activeClaudeRegistration(process.ppid, "fixture-conversation");
  expect(next.hello.owner_generation).toBe((f.active.hello.owner_generation ?? 0) + 1);
  const stale = f.rpc(f.active.hello);
  await expect(stale.call("hook.poll", { event: "PostToolUse" })).rejects.toMatchObject({ code: -32020 });
  expect(f.output).toEqual([]);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
}));

it("leaves previews and receipts to the root even with a custom agent type", diagnosticTest(async () => {
  const f = await fixture();
  const root = { session_id: "fixture-conversation", cwd: f.repoA, agent_type: "reviewer" };
  for (const event of ["PostToolUse", "Stop", "SessionEnd", "SessionStart"]) {
    await runHook(event, [], { payload: { ...root, agent_id: "nested" } });
  }
  expect(f.requests).not.toHaveBeenCalled();
  expect(f.output).toEqual([]);
  expect(await activeClaudeRegistration(process.ppid)).toEqual(f.active);
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "unread" }]);
  await runHook("PostToolUse", [], { payload: root });
  expect(f.output.join("")).toContain("synthetic unread hook message");
  expect(f.hub.db.prepare("SELECT state FROM deliveries").all()).toEqual([{ state: "read" }]);
}));
