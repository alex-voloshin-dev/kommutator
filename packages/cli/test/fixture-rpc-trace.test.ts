import { expect, it, vi } from "vitest";
import { IpcError } from "../src/ipc-client.js";
import { FixtureRpcTrace, tracedFixture } from "./fixture-rpc-trace.js";

it("records method, test-local ID, phase and elapsed time before cleanup while preserving both failures", async () => {
  let time = 10;
  const trace = new FixtureRpcTrace(() => time);
  const original = new IpcError("private journal /secret token", undefined, { phase: "ipc-hello", reason: "timeout" });
  const cleanup = new Error("cleanup failed");
  const reports: unknown[] = [];
  const failure = await tracedFixture(trace, async () => {
    await trace.call("client", "whoami", async () => { time += 100; throw original; });
  }, async () => {
    expect(reports).toHaveLength(1);
    trace.begin("hub", "session.gone")();
    throw cleanup;
  }, value => reports.push(value)).catch(error => error);
  expect(failure).toBeInstanceOf(AggregateError);
  expect(failure.errors).toEqual([original, cleanup]);
  expect(reports).toEqual([{ event: "operation-fixture-failure", id_scope: "test-local-call-ordinal", dropped: 0, events: [
    { trace_id: 1, lane: "client", method: "whoami", event: "dispatch", at_ms: 0 },
    { trace_id: 1, lane: "client", method: "whoami", event: "failure", at_ms: 100, elapsed_ms: 100, phase: "ipc-hello", reason: "timeout" },
  ] }]);
  expect(JSON.stringify(reports)).not.toMatch(/private|secret|token|session.gone/);
});

it("stays silent for expected rejected calls and does not alter return values", async () => {
  const trace = new FixtureRpcTrace(); const report = vi.fn();
  const expected = new IpcError("timeout", undefined, { phase: "ipc-request", reason: "timeout" });
  const value = { body: "not diagnostic data" };
  await tracedFixture(trace, async () => {
    await expect(trace.call("client", "operation.submit", async () => { throw expected; })).rejects.toBe(expected);
    expect(await trace.call("client", "operation.status", async () => value)).toBe(value);
  }, async () => {}, report);
  expect(report).not.toHaveBeenCalled();
  expect(JSON.stringify(trace.snapshot())).not.toContain(value.body);
});

it("bounds history and redacts unknown method and injected diagnostic strings", async () => {
  let time = 0; const trace = new FixtureRpcTrace(() => ++time);
  const bad = new IpcError("not recorded");
  Object.defineProperty(bad, "diagnostic", { value: { phase: "/private/phase", reason: "token-secret" } });
  for (let index = 0; index < 40; index++) {
    await expect(trace.call("client", "private-method-token", async () => { throw bad; })).rejects.toBe(bad);
  }
  const snapshot = trace.snapshot();
  expect(snapshot.events).toHaveLength(64);
  expect(snapshot.dropped).toBe(16);
  expect(snapshot.events[0]?.trace_id).toBe(9);
  expect(snapshot.events.at(-1)?.trace_id).toBe(40);
  expect(snapshot.events.every(event => event.method === "other")).toBe(true);
  expect(JSON.stringify(snapshot)).not.toMatch(/private|token|not recorded/);
  expect(Buffer.byteLength(JSON.stringify(snapshot))).toBeLessThan(16_384);
});

it("preserves the body error if diagnostic reporting itself fails", async () => {
  const original = new Error("original"); const close = vi.fn(async () => {});
  await expect(tracedFixture(new FixtureRpcTrace(), async () => { throw original; }, close,
    () => { throw new Error("report failed"); })).rejects.toBe(original);
  expect(close).toHaveBeenCalledOnce();
});

it("records undefined rejection as a failure rather than a successful response", async () => {
  const trace = new FixtureRpcTrace();
  await expect(trace.call("client", "whoami", async () => { throw undefined; })).rejects.toBeUndefined();
  expect(trace.snapshot().events.at(-1)?.event).toBe("failure");
});

it("retains a pending hub request in the failure snapshot when cleanup later completes it", async () => {
  let time = 0;
  const trace = new FixtureRpcTrace(() => time);
  const finish = trace.begin("hub", "message.send");
  const original = new Error("unexpected assertion");
  const reports: unknown[] = [];
  await expect(tracedFixture(trace, async () => { time = 100; throw original; }, async () => {
    time = 150; finish();
  }, value => reports.push(value))).rejects.toBe(original);
  expect(reports).toEqual([{ event: "operation-fixture-failure", id_scope: "test-local-call-ordinal", dropped: 0, events: [
    { trace_id: 1, lane: "hub", method: "message.send", event: "dispatch", at_ms: 0 },
  ] }]);
  expect(trace.snapshot().events.at(-1)).toMatchObject({ event: "response", elapsed_ms: 150 });
});

it("preserves cleanup-only failure without inventing a failed request snapshot", async () => {
  const original = new Error("cleanup only"); const report = vi.fn();
  await expect(tracedFixture(new FixtureRpcTrace(), async () => {}, async () => { throw original; }, report)).rejects.toBe(original);
  expect(report).not.toHaveBeenCalled();
});
