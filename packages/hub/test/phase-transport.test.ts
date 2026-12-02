import { afterEach, expect, it, vi } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { once } from "node:events";
import { createHubServer } from "../src/server.js";
import { createHubRuntime } from "../src/rpc.js";
import { openDatabase } from "../src/db.js";
import { PhaseRecorder, type PhaseRecord } from "../src/phase-recorder.js";

afterEach(() => vi.restoreAllMocks());

type Scenario = "request-report" | "notification-report" | "primary-send" | "fallback-send" | "connection-report" | "notification";
async function exercise(mode: "disabled" | "enabled" | "faulting", scenario: Scenario) {
  const db = openDatabase(":memory:");
  const recorder = mode === "disabled" ? undefined : new PhaseRecorder();
  if (mode === "faulting") vi.spyOn(recorder!, "record").mockImplementation(() => { throw new Error("diagnostics"); });
  const callbackError = new Error("callback failure");
  const calls: string[] = [];
  const runtime = createHubRuntime({ db, ...(recorder ? { phases: recorder } : {}), onError: () => { calls.push("rpc-report"); throw callbackError; } });
  const server = createHubServer({ db, key: "0123456789abcdef", runtime, onConnectionError: () => {
    calls.push("connection-report");
    if (scenario === "connection-report") throw callbackError;
  } });
  let accepted: WebSocket | undefined;
  const upgrade = WebSocketServer.prototype.handleUpgrade;
  const spy = vi.spyOn(WebSocketServer.prototype, "handleUpgrade").mockImplementation(function (this: WebSocketServer, req, socket, head, cb) {
    return upgrade.call(this, req, socket, head, (ws, request) => { accepted = ws; cb(ws, request); });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing address");
  const client = new WebSocket(`ws://127.0.0.1:${address.port}`, { headers: { authorization: "Bearer 0123456789abcdef" } });
  await once(client, "open");
  spy.mockRestore();
  if (!accepted) throw new Error("missing socket");
  const sends: string[] = [];
  let attempt = 0;
  vi.spyOn(accepted, "send").mockImplementation(data => {
    calls.push("send"); sends.push(String(data)); attempt++;
    if (["primary-send", "fallback-send"].includes(scenario) && (attempt === 1 || scenario === "fallback-send")) throw new Error("send failure");
  });
  if (["request-report", "notification-report", "connection-report"].includes(scenario)) vi.spyOn(db, "prepare").mockImplementation(() => { throw new Error("SQL failure"); });
  const raw = JSON.stringify({ ...(["notification", "notification-report"].includes(scenario) ? {} : { id: 1 }), method: "status" });
  let thrown = false;
  try { accepted.emit("message", Buffer.from(raw), false); } catch (error) { expect(error).toBe(callbackError); thrown = true; }
  const records: PhaseRecord[] = [];
  if (recorder) while (recorder.pending) records.push(...recorder.take(64));
  client.terminate();
  await new Promise<void>(resolve => server.close(() => resolve()));
  db.close();
  vi.restoreAllMocks();
  return { calls, sends, thrown, records };
}

it.each<Scenario>(["request-report", "notification-report", "primary-send", "fallback-send", "connection-report", "notification"])("preserves send/callback/throw behavior and fallback correlation: %s", async scenario => {
  const baseline = await exercise("disabled", scenario);
  const enabled = await exercise("enabled", scenario);
  const faulting = await exercise("faulting", scenario);
  const outcomes = ({ calls, sends, thrown }: typeof baseline) => ({ calls, sends, thrown });
  expect(outcomes(enabled)).toEqual(outcomes(baseline));
  expect(outcomes(faulting)).toEqual(outcomes(baseline));
  const records = enabled.records.filter((p): p is Extract<PhaseRecord, { kind: "phase" }> => p.kind === "phase");
  expect(new Set(records.map(p => p.dispatch))).toEqual(new Set([1]));
  const sends = records.filter(p => p.phase === "reply-submit" && p.edge === "enter");
  expect(sends).toHaveLength(enabled.sends.length);
  if (["primary-send", "fallback-send"].includes(scenario)) {
    expect(sends).toHaveLength(2);
    expect(records.filter(p => p.phase === "reply-submit" && p.edge === "exit").map(p => p.outcome))
      .toEqual(["throw", scenario === "fallback-send" ? "throw" : "ok"]);
  }
  if (["request-report", "notification-report"].includes(scenario)) {
    expect(records.find(p => p.phase === "dispatch" && p.edge === "finally")).toMatchObject({ terminal: "throw" });
    expect(records.at(-1)).toMatchObject({ phase: "reply-submit", edge: "exit", outcome: "ok", dispatch: 1 });
  }
  if (scenario === "notification") expect(records.some(p => p.phase === "encode")).toBe(false);
});

it.each(["disabled", "enabled", "faulting"] as const)("keeps replaced-host frames fenced with %s diagnostics", async mode => {
  const db = openDatabase(":memory:");
  const phases = mode === "disabled" ? undefined : new PhaseRecorder();
  if (mode === "faulting") vi.spyOn(phases!, "record").mockImplementation(() => { throw new Error("diagnostic failure"); });
  const runtime = createHubRuntime({ db, ...(phases ? { phases } : {}) });
  const server = createHubServer({ db, key: "0123456789abcdef", runtime });
  const sockets: WebSocket[] = [];
  const upgrade = WebSocketServer.prototype.handleUpgrade;
  vi.spyOn(WebSocketServer.prototype, "handleUpgrade").mockImplementation(function (this: WebSocketServer, req, socket, head, cb) {
    return upgrade.call(this, req, socket, head, (ws, request) => { sockets.push(ws); cb(ws, request); });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("address missing");
  const clients: WebSocket[] = [];
  try {
    for (let index = 0; index < 2; index++) {
      const client = new WebSocket(`ws://127.0.0.1:${address.port}`, { headers: { authorization: "Bearer 0123456789abcdef" } });
      clients.push(client);
      await once(client, "open");
      if (index === 1) vi.spyOn(sockets[0]!, "close").mockImplementation(() => {});
      const reply = once(client, "message");
      client.send(JSON.stringify({ id: index, method: "hello", params: { host: "same-host", agentd_version: "fixture", protocol_version: 1 } }));
      await reply;
    }
    const direct = vi.spyOn(runtime, "dispatch"), observed = vi.spyOn(runtime, "dispatchObserved");
    const old = sockets[0]!;
    const terminate = vi.spyOn(old, "terminate");
    old.emit("message", Buffer.from('{"id":3,"method":"status"}'), false);
    expect(terminate).toHaveBeenCalledOnce();
    expect(direct).not.toHaveBeenCalled(); expect(observed).not.toHaveBeenCalled();
  } finally {
    for (const client of clients) client.terminate();
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close();
  }
});
