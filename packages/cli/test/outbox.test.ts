import { expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { startDaemon, RpcError, type HubTransport } from "@kommutator/agentd";
import { createConformanceHarness, RemoteRpcError } from "@kommutator/hub/testing";
import { OperationStatus, OutboxInspection, OutboxDisposeResult, PROTOCOL_VERSION } from "@kommutator/protocol";
import { compactStatus, statusHealthDetails } from "../src/mcp-projections.js";
const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));
it("validates arguments before IPC and never starts a missing daemon", async () => {
  const home = await mkdtemp(join(tmpdir(), "kom-outbox-cli-"));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [entry, "outbox", ...args], {
    env: { ...process.env, KOM_HOME: home, NODE_ENV: "production" }, timeout: 5000,
  });
  try {
    await expect(run("inspect", "--id", "1.5")).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("positive integer") });
    await expect(run("dispose", "--id", "1", "--revision", "short", "--request-id", "invalid", "--reason", "work-reconciled", "--reference", "ticket")).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("Invalid outbox arguments") });
    await expect(run("inspect", "--id", "1")).rejects.toMatchObject({ code: 1 });
    expect(await readdir(home)).toEqual([]);
  } finally { await rm(home, { recursive: true, force: true }); }
});


it("runs built CLI preview/apply/replay against a real socket while preserving other active failures", async () => {
  const home = await mkdtemp(join(tmpdir(), "kom-outbox-e2e-"));
  const hub = createConformanceHarness(); const remote = hub.connect("host");
  const calls: string[] = [];
  const transport: HubTransport = { connected: true, start() {}, async close() { remote.disconnect(); }, async request(method, params) {
    calls.push(method);
    try { return remote.request(method, params); }
    catch (error) { if (error instanceof RemoteRpcError) throw new RpcError(error.code, error.message); throw error; }
  } };
  const daemon = await startDaemon({ home, transport, config: { host: "host", hub: "http://localhost:8787", key: "fixture-outbox-test-key" },
    processStart: async () => "birth", isAlive: async () => true });
  const run = async (...args: string[]) => {
    const result = await promisify(execFile)(process.execPath, [entry, "outbox", ...args], {
      env: { ...process.env, KOM_HOME: home, NODE_ENV: "production" }, timeout: 5000,
    });
    return JSON.parse(result.stdout) as unknown;
  };
  try {
    const owner = daemon.core.peer();
    await daemon.core.request(owner, "ipc.hello", { client: "shim", vendor: "codex", vendor_session_id: "cli-test-root",
      pid: 123, cwd: "/fixture", protocol_version: PROTOCOL_VERSION, runtime_contract: 4 });
    const operationIds = [randomUUID(), randomUUID()];
    for (const operation_id of operationIds) {
      expect(await daemon.core.request(owner, "operation.submit", { operation_id, method: "message.send",
        params: { message: { to: ["absent@host"], body: "PRIVATE-CLI-PAYLOAD", origin: "agent", force_wake: false } } })).toMatchObject({ outcome: "blocked" });
    }
    const rows = daemon.core.registry.outbox(); expect(rows).toHaveLength(2);
    const first = rows[0]!; const remaining = rows[1]!;
    const preview = OutboxInspection.parse(await run("inspect", "--id", String(first.id)));
    expect(preview).toMatchObject({ eligible: true, tracked: true, operation_id: operationIds[0] });
    expect(JSON.stringify(preview)).not.toContain("PRIVATE-CLI-PAYLOAD");
    const args = ["dispose", "--id", String(first.id), "--revision", preview.revision, "--request-id", randomUUID(),
      "--reason", "work-reconciled", "--reference", "operator fixture 42"];
    const requestsBefore = calls.length;
    const disposed = OutboxDisposeResult.parse(await run(...args));
    expect(disposed).toMatchObject({ id: first.id, replayed: false, disposition: { reference: "operator fixture 42", actor: "local-cli" } });
    expect(OutboxDisposeResult.parse(await run(...args))).toEqual({ ...disposed, replayed: true });
    expect(OutboxInspection.parse(await run("inspect", "--id", String(first.id)))).toMatchObject({ eligible: false, ineligible_reason: "disposed", disposition: disposed.disposition });
    await daemon.core.flush();
    expect(calls.length).toBe(requestsBefore);
    expect(daemon.core.registry.outboxEntry(first.id)).toEqual(first);
    expect(daemon.core.registry.outbox()).toEqual([remaining]);
    expect(OperationStatus.parse(await daemon.core.request(owner, "operation.status", { operation_id: operationIds[0] }))).toMatchObject({ outcome: "blocked" });
    const status = daemon.core.status();
    expect(status).toMatchObject({ disposed_count: 1, outbox_depth: 1, health: { state: "degraded" } });
    expect(status.disposition_warning).toContain("uncertain remote outcomes");
    expect(compactStatus(statusHealthDetails(status))).toMatchObject({ disposed_count: 1, health: { state: "degraded" },
      outbox_summary: { total: 1, blocked: 1 }, health_details: { backlog: { total: 1, blocked: 1, examples: [{ id: remaining.id }] } } });
    await expect(run(...args.slice(0, -1), "different reference")).rejects.toMatchObject({ code: 1 });
    expect(daemon.core.registry.disposedCount()).toBe(1);
  } finally { await daemon.close(); hub.close(); await rm(home, { recursive: true, force: true }); }
});
