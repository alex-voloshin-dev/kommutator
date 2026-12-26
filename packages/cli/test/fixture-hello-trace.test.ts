import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDaemon, Projects, type HubTransport } from "@kommutator/agentd";
import { beginHelloPhase } from "@kommutator/agentd/hello-observer";
import { createConformanceHarness } from "@kommutator/hub/testing";
import { IpcClient } from "../src/ipc-client.js";
import { FixtureRpcTrace } from "./fixture-rpc-trace.js";
import { FixtureHelloTrace, COLD_HELLO_COVERAGE, instrumentHelloFixture } from "./fixture-hello-trace.js";

afterEach(() => vi.restoreAllMocks());

it("records deterministic nested ordering and remaining budget without operation values", async () => {
  let time = 0;
  const trace = new FixtureHelloTrace(() => time);
  const connect = trace.begin("client-connect", 90);
  time = 5; connect("end");
  const wait = trace.begin("client-hello-wait", 85);
  const secret = { body: "private-value" };
  const value = trace.sync("registry-transaction", () => { time = 12; return secret; });
  expect(value).toBe(secret);
  time = 15; wait("end");
  const snapshot = trace.snapshot({ "client-connect": 1, "client-hello-wait": 1, "registry-transaction": 1 });
  expect(snapshot.coverage.complete).toBe(true);
  expect(snapshot.events).toEqual([
    { span: 1, phase: "client-connect", edge: "begin", at_ms: 0, budget_ms: 90 },
    { span: 1, phase: "client-connect", edge: "end", at_ms: 5 },
    { span: 2, phase: "client-hello-wait", edge: "begin", at_ms: 5, budget_ms: 85 },
    { span: 3, phase: "registry-transaction", edge: "begin", at_ms: 5 },
    { span: 3, phase: "registry-transaction", edge: "end", at_ms: 12 },
    { span: 2, phase: "client-hello-wait", edge: "end", at_ms: 15 },
  ]);
  expect(JSON.stringify(snapshot)).not.toContain("private-value");
  let finish!: () => void;
  const blocked = trace.async("daemon-hello", () => new Promise<void>(resolve => { finish = resolve; }));
  expect(trace.snapshot({ "daemon-hello": 1 }).coverage.complete).toBe(false);
  time = 20; finish(); await blocked;
  expect(trace.snapshot({ "daemon-hello": 1 }).coverage.complete).toBe(true);
});

it("rejects missing, failed, prohibited, truncated, duplicated and unvalidated coverage", () => {
  const trace = new FixtureHelloTrace(() => 0);
  expect(trace.snapshot(COLD_HELLO_COVERAGE).coverage.complete).toBe(false);
  expect(trace.snapshot().coverage.complete).toBe(false);
  trace.begin("client-connect")("end");
  trace.begin("daemon-hello")("failure");
  expect(trace.snapshot({ "client-connect": 1 }).coverage.complete).toBe(false);
  const timeout = new FixtureHelloTrace(() => 0);
  timeout.begin("client-connect")("end");
  timeout.begin("client-hello-timeout")("end");
  expect(timeout.snapshot({ "client-connect": 1, "client-hello-timeout": 0 }).coverage.complete).toBe(false);
  const truncated = new FixtureHelloTrace(() => 0, 2);
  truncated.begin("client-connect")("end"); truncated.begin("client-connect")("end");
  expect(truncated.snapshot({ "client-connect": 1 }).coverage.complete).toBe(false);
  const invalid = new FixtureHelloTrace(() => 0);
  invalid.begin("private-token-path")("end");
  invalid.begin("client-connect", Number.NaN)("end");
  const done = invalid.begin("client-connect"); done("end"); done("end");
  expect(invalid.snapshot({ "client-connect": 1 }).coverage.complete).toBe(false);
  expect(JSON.stringify(invalid.snapshot())).not.toMatch(/private-token|NaN/);
  const bounded = new FixtureHelloTrace(() => 0);
  for (let i = 0; i < 200; i++) bounded.begin("client-connect")("end");
  expect(bounded.snapshot().events).toHaveLength(256);
  expect(Buffer.byteLength(JSON.stringify(bounded.snapshot()))).toBeLessThan(65_536);
});

it("contains observer exceptions and duplicate completion without swallowing operation rejection", async () => {
  expect(beginHelloPhase(undefined, "client-connect")).toBeUndefined();
  expect(beginHelloPhase(() => { throw new Error("private observer"); }, "client-connect")).toBeUndefined();
  const done = vi.fn(() => { throw new Error("private completion"); });
  const observed = beginHelloPhase(() => done, "client-connect");
  expect(() => { observed?.("end"); observed?.("failure"); }).not.toThrow();
  expect(done).toHaveBeenCalledTimes(1);
  const trace = new FixtureHelloTrace(() => 0);
  const rejected = new Error("original");
  await expect(trace.async("daemon-hello", async () => { throw rejected; })).rejects.toBe(rejected);
  expect(trace.snapshot({ "daemon-hello": 1 }).coverage.failed).toBe(1);
});

// This controlled integration is not the activity-cwd reproducer: no real owner/Git probe
// or runHook is invoked. It verifies callbacks reach the actual bundled implementation.
it.each(["complete", "client-observer-missing", "wrappers-missing", "project-wrapper-missing"])(
  "verifies bundled instrumentation with %s", async mode => {
    const home = await mkdtemp(join(tmpdir(), "kom-hello-diagnostic-"));
    const hub = createConformanceHarness(); const remote = hub.connect("diagnostic");
    let tick = 0; const trace = new FixtureHelloTrace(() => tick++);
    const transport: HubTransport = { connected: true, start() {}, async close() {}, async request(method, params) { return remote.request(method, params); } };
    vi.spyOn(Projects.prototype, "key").mockResolvedValue("fixture-project");
    const daemon = await startDaemon({ home, transport, project: "fixture-project", helloObserver: trace.observer,
      processStart: () => trace.async("process-birth", async () => "fixture-birth"),
      config: { host: "diagnostic", hub: "http://localhost:8787", key: "synthetic-diagnostic-key" } });
    const restore = mode === "wrappers-missing" ? () => {} : instrumentHelloFixture(daemon.core, trace);
    if (mode === "project-wrapper-missing") Projects.prototype.key = async () => "fixture-project";
    const observer = mode === "client-observer-missing" ? {} : { helloObserver: trace.observer };
    const cli = new IpcClient({ ...observer, endpoint: daemon.paths.ipc, timeoutMs: 500,
      hello: () => ({ client: "cli", protocol_version: 1, pid: process.pid }) });
    const hook = new IpcClient({ ...observer, endpoint: daemon.paths.ipc, timeoutMs: 500,
      hello: () => ({ client: "hook", hook_event: "SessionStart", protocol_version: 1, runtime_contract: 4, pid: process.pid,
        ppid: process.ppid, vendor: "claude-code", vendor_session_id: "fixture-conversation", cwd: home }) });
    try {
      await cli.call("daemon.runtime", {});
      await hook.call("whoami");
      const snapshot = trace.snapshot(COLD_HELLO_COVERAGE);
      expect(snapshot.coverage.complete, JSON.stringify(snapshot.coverage)).toBe(mode === "complete");
      if (mode === "complete") {
        expect(snapshot.clock_domain).toBe("fixture-process-monotonic");
        const start = snapshot.events.findIndex(event => event.phase === "registration-result" && event.edge === "begin");
        const committed = snapshot.events.findIndex((event, index) => index > start && event.phase === "registry-commit" && event.edge === "end");
        const admission = snapshot.events.findIndex(event => event.phase === "registry-commit" && event.edge === "end");
        expect(admission).toBeGreaterThan(-1);
        const reply = snapshot.events.findIndex((event, index) => index > admission && event.phase === "server-hello-reply" && event.edge === "end");
        const receive = snapshot.events.findIndex((event, index) => index > reply && event.phase === "client-hello-receive" && event.edge === "end");
        expect(start).toBeGreaterThan(-1); expect(committed).toBeGreaterThan(start);
        expect(reply).toBeGreaterThan(-1); expect(receive).toBeGreaterThan(reply); expect(start).toBeGreaterThan(receive);
      }
    } finally {
      cli.close(); hook.close(); restore(); await daemon.close(); hub.close(); await rm(home, { recursive: true, force: true });
    }
  });


it("correlates RPC and phase events with one origin despite separate construction times", () => {
  let time = 100;
  const now = () => time;
  const origin = now();
  const rpc = new FixtureRpcTrace(now, origin);
  time = 130;
  const hello = new FixtureHelloTrace(now, 256, origin);
  time = 140;
  const finishRpc = rpc.begin("client", "whoami");
  time = 145;
  const finishHello = hello.begin("client-hello-wait", 90);
  time = 160; finishHello("end");
  time = 170; finishRpc();
  const rpcEvents = rpc.snapshot().events;
  const helloEvents = hello.snapshot({ "client-hello-wait": 1 }).events;
  expect(rpcEvents.map(event => event.at_ms)).toEqual([40, 70]);
  expect(helloEvents.map(event => event.at_ms)).toEqual([45, 60]);
  expect(helloEvents[0]!.at_ms - rpcEvents[0]!.at_ms).toBe(5);
  expect(rpcEvents[1]!.at_ms - helloEvents[1]!.at_ms).toBe(10);
  // Existing callers still get a private construction-time origin by default.
  const independentRpc = new FixtureRpcTrace(now);
  time = 180;
  const independentHello = new FixtureHelloTrace(now);
  independentRpc.begin("client", "whoami")();
  independentHello.begin("client-hello-wait")("end");
  expect(independentRpc.snapshot().events[0]?.at_ms).toBe(10);
  expect(independentHello.snapshot().events[0]?.at_ms).toBe(0);
});
