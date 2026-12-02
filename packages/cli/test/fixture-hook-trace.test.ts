import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { recordHookObservation } from "../src/hook-observations.js";
import { IpcError } from "../src/ipc-client.js";
import { FixtureRpcTrace } from "./fixture-rpc-trace.js";
import { tracedHookFixture } from "./fixture-hook-trace.js";

it.each(["SessionStart", "PostToolUse"])("captures %s failure evidence before cleanup without replacing either failure", async event => {
  const home = await mkdtemp(join(tmpdir(), "kom-hook-trace-private-"));
  try {
    const root = "private-root-token";
    const original = new Error("original assertion private-body");
    const teardown = new Error("teardown private-path");
    let time = 0;
    const trace = new FixtureRpcTrace(() => time);
    const reports: unknown[] = [];
    const result = await tracedHookFixture(trace, () => home, async () => {
      // SessionStart represents setup failure, before the rest of the fixture exists.
      const method = event === "SessionStart" ? "whoami" : "hook.ack";
      const phase = event === "SessionStart" ? "ipc-hello" : "hook-ack";
      await expect(trace.call("client", method, async () => {
        time = 90;
        throw new IpcError("private rpc error", undefined, { phase: "ipc-hello", reason: "timeout" });
      })).rejects.toBeInstanceOf(IpcError);
      await recordHookObservation(event, event === "SessionStart" ? "failed" : "output-written-ack-unverified",
        root, home, 0, { phase, reason: "ipc-timeout" });
      // Malformed records and injected diagnostic strings must never enter the snapshot.
      await writeFile(join(home, "hook-observations", "1.json"), JSON.stringify({
        event, outcome: "failed", at: "2026-12-02T00:00:00.000Z", phase: home, reason: root,
      }));
      throw original;
    }, async () => {
      expect(reports).toHaveLength(1);
      await rm(home, { recursive: true, force: true });
      trace.begin("hub", "session.gone")();
      throw teardown;
    }, value => reports.push(value)).catch(error => error);
    expect(result).toBeInstanceOf(AggregateError);
    expect(result.errors).toEqual([original, teardown]);
    expect(reports).toMatchObject([{ event: "hook-fixture-failure", dropped: 0, events: [
      { trace_id: 1, lane: "client", event: "dispatch", at_ms: 0 },
      { trace_id: 1, lane: "client", event: "failure", at_ms: 90, elapsed_ms: 90, phase: "ipc-hello", reason: "timeout" },
    ], observations: [{ event, outcome: event === "SessionStart" ? "failed" : "output-written-ack-unverified",
      phase: event === "SessionStart" ? "ipc-hello" : "hook-ack", reason: "ipc-timeout" }] }]);
    const encoded = JSON.stringify(reports);
    expect(encoded).not.toMatch(/private|root_hash|session.gone/);
    expect(encoded).not.toContain(home);
    expect(encoded).toContain(event === "SessionStart" ? "whoami" : "hook.ack");
  } finally { await rm(home, { recursive: true, force: true }); }
});

it("keeps reporter and observation-location failures best effort, including failure before setup", async () => {
  const original = new Error("setup failed");
  const report = vi.fn(() => { throw new Error("report failed"); });
  const close = vi.fn(async () => {});
  await expect(tracedHookFixture(new FixtureRpcTrace(), () => undefined, async () => { throw original; }, close, report)).rejects.toBe(original);
  expect(report).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  await expect(tracedHookFixture(new FixtureRpcTrace(), () => { throw new Error("location failed"); },
    async () => { throw original; }, close, report)).rejects.toBe(original);
  expect(close).toHaveBeenCalledTimes(2);
});

it("keeps successful bodies and expected rejections silent", async () => {
  const report = vi.fn();
  await tracedHookFixture(new FixtureRpcTrace(), () => undefined, async () => {
    await expect(Promise.reject(new Error("expected"))).rejects.toThrow("expected");
  }, async () => {}, report);
  expect(report).not.toHaveBeenCalled();
});

it("bounds observation snapshots to the fixed slots and RPC history to 64 events", async () => {
  const home = await mkdtemp(join(tmpdir(), "kom-hook-trace-private-"));
  const trace = new FixtureRpcTrace();
  let report: unknown;
  const original = new Error("assertion");
  await expect(tracedHookFixture(trace, () => home, async () => {
    for (let slot = 0; slot < 70; slot++) {
      await recordHookObservation("Stop", "attempted", "private-root", home, slot);
      trace.begin("hub", "inbox.list")();
    }
    throw original;
  }, () => rm(home, { recursive: true, force: true }), value => { report = value; })).rejects.toBe(original);
  expect(report).toMatchObject({ dropped: 76, observations: expect.any(Array) });
  const parsed = JSON.parse(JSON.stringify(report)) as { observations: unknown[]; events: unknown[] };
  expect(parsed.observations).toHaveLength(64);
  expect(parsed.events).toHaveLength(64);
  expect(Buffer.byteLength(JSON.stringify(report))).toBeLessThan(32_768);
});
