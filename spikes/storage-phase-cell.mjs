#!/usr/bin/env node
// Disposable low-load/overload qualification. Never connects to an existing hub.
import { fork } from "node:child_process";
import { mkdtemp, readFile, writeFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { sendTerminalReport, receiveTerminalReport } from "./storage-phase-terminal.mjs";
import { analyzeCell, completionMetrics } from "./storage-phase-analysis.mjs";
import WebSocket from "../packages/hub/node_modules/ws/wrapper.mjs";

const script = fileURLToPath(import.meta.url);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
if (process.argv[2] === "--child") {
  const [{ openDatabase }, { createHubRuntime }, { createHubServer }, { PhaseRecorder }, { PhaseExporter }] = await Promise.all([
    import("../packages/hub/dist/db.js"), import("../packages/hub/dist/rpc.js"), import("../packages/hub/dist/server.js"),
    import("../packages/hub/dist/phase-recorder.js"), import("../packages/hub/dist/phase-exporter.js"),
  ]);
  const { open } = await import("node:fs/promises");
  const { dir, key, enabled, stalls } = JSON.parse(process.argv[3]);
  const db = openDatabase(join(dir, "fixture.db"));
  const recorder = enabled ? new PhaseRecorder(false) : undefined;
  let exporter;
  let lag = 0, occupancy = 0;
  const drains = [];
  const evidence = { phaseAttempts: 0, admitted: 0, full: 0, discarded: 0, pendingIO: 0, peakPendingIO: 0, maxBatchBytes: 0, maxBatchRecords: 0, maxRecordBytes: 0, allocationBytes: recorder?.allocationBytes ?? 0, captureActivated: false };
  let resolveFinished;
  const finished = new Promise(resolve => { resolveFinished = resolve; });
  if (recorder) {
    const record = recorder.record.bind(recorder);
    recorder.record = (...args) => {
      const before = recorder.pending;
      const active = evidence.captureActivated && !recorder.reason;
      record(...args);
      if (active) {
        evidence.phaseAttempts++;
        if (recorder.pending === before + 1) evidence.admitted++;
        else if (before === 1024 && recorder.pending === before) evidence.full++;
      }
      occupancy = Math.max(occupancy, recorder.pending);
    };
    const stop = recorder.stop.bind(recorder);
    recorder.stop = reason => { evidence.discarded += recorder.pending; return stop(reason); };
  }
  if (recorder) {
    const output = await open(join(dir, "capture.jsonl"), "wx", 0o600);
    exporter = new PhaseExporter(recorder, async batch => {
      const lines = batch.trimEnd().split("\n");
      const records = lines.map(line => JSON.parse(line));
      evidence.pendingIO++;
      evidence.peakPendingIO = Math.max(evidence.peakPendingIO, evidence.pendingIO);
      evidence.maxBatchBytes = Math.max(evidence.maxBatchBytes, Buffer.byteLength(batch));
      evidence.maxBatchRecords = Math.max(evidence.maxBatchRecords, records.length);
      evidence.maxRecordBytes = Math.max(evidence.maxRecordBytes, ...lines.map(line => Buffer.byteLength(line) + 1));
      try {
        await output.writeFile(batch);
        for (const r of records) if (r.kind === "phase") lag = Math.max(lag, recorder.time() - r.mono_us);
        drains.push({ mono_us: recorder.time(), seqs: records.map(record => record.seq) });
      } finally { evidence.pendingIO--; }
    }, async () => { try { await output.close(); } finally { resolveFinished(); } });
    exporter.start("0.19.2");
    while (!recorder.token()) await sleep(5);
    evidence.captureActivated = true;
  }
  const runtime = createHubRuntime({ db, ...(recorder ? { phases: recorder } : {}) });
  const exec = db.exec.bind(db);
  let pendingStall;
  let commits = 0;
  const stallWindows = [];
  // BEGIN/body/COMMIT delays are controlled synthetic operations; no real SQL tracing.
  db.exec = sql => {
    if (pendingStall && ((pendingStall.phase === "begin" && sql === "BEGIN IMMEDIATE") || (pendingStall.phase === "commit" && sql === "COMMIT"))) stall();
    const result = exec(sql);
    if (sql === "COMMIT") commits++;
    return result;
  };
  const prepare = db.prepare.bind(db);
  db.prepare = sql => {
    if (pendingStall?.phase === "body" && db.isTransaction) stall();
    return prepare(sql);
  };
  function stall() {
    const item = pendingStall; pendingStall = undefined;
    const start_mono_us = recorder?.time();
    const from = process.hrtime.bigint();
    const wall = Date.now();
    while (Number(process.hrtime.bigint() - from) / 1e6 < 250) { /* bounded synchronous fixture stall */ }
    stallWindows.push({ index: item.index, phase: item.phase, start_mono_us, wall_ms: wall, elapsed_ms: Number(process.hrtime.bigint() - from) / 1e6, mono_us: recorder?.time() });
  }
  const server = createHubServer({ db, key, runtime });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const sample = setInterval(() => { occupancy = Math.max(occupancy, recorder?.pending ?? 0); }, 10); sample.unref();
  const cpu = process.cpuUsage();
  const birth = (await readFile(`/proc/${process.pid}/stat`, "utf8")).split(") ")[1].split(" ")[19];
  process.send({ event: "ready", port: server.address().port, pid: process.pid, birth, wall_ms: Date.now(), mono_ms: performance.now() });
  let stopping = false;
  process.on("disconnect", () => {
    if (stopping) return;
    stopping = true;
    clearInterval(sample); exporter?.stop(); server.close(() => db.close());
  });
  process.on("message", async message => {
    if (message.event === "stall" && stalls && !pendingStall) pendingStall = { index: message.index, phase: message.phase };
    if (message.event === "stats") process.send({ event: "stats", full: recorder?.snapshotCounters().full ?? 0, occupancy: recorder?.pending ?? 0 });
    if (message.event === "stop" && !stopping) {
      stopping = true;
      clearInterval(sample);

      const rows = Object.fromEntries(["messages", "deliveries", "board_versions"].map(table => [table, db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n]));
      const domainRows = db.prepare("SELECT m.id, m.idempotency_key, d.seq, d.state FROM messages m JOIN deliveries d ON d.message_id = m.id ORDER BY d.seq").all();
      const boardVersions = db.prepare("SELECT version FROM board_versions ORDER BY version").all();
      const receipts = db.prepare("SELECT count(*) AS n FROM deliveries WHERE state='read'").get().n;
      const sequences = db.prepare("SELECT next_seq FROM sessions ORDER BY id").all();
      exporter?.stop();
      await new Promise(resolve => server.close(resolve));
      db.close();
      const domainClosed_ms = performance.now();
      if (exporter) await finished;
      const counters = recorder?.snapshotCounters();
      try {
        await sendTerminalReport({ event: "closed", domainClosed_ms, evidence, cpu: process.cpuUsage(cpu), rss: process.memoryUsage().rss, counters, rows, domainRows, boardVersions, receipts, sequences, occupancy, lag_us: lag, drains, commits, stallWindows, unresolvedStall: pendingStall !== undefined });
      } catch { process.exitCode = 1; }
      finally { if (process.connected) process.disconnect(); }
    }
  });
} else {
  const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, value] = arg.replace(/^--/, "").split("="); return [key, value ?? true]; }));
  const rate = Number(args.rate ?? 1), seconds = Number(args.seconds ?? 300);
  const mix = args.mix ?? "mixed", enabled = args.enabled !== "false", stalls = args.stalls !== "false";
  if (![1, 2, 5, 10, 50].includes(rate) || !["mixed", "transactional"].includes(mix) || !Number.isFinite(seconds) || seconds < 1 || seconds > 300 || !args.output) throw new Error("usage: --output=/private/directory --rate=1|2|5|10|50 --mix=mixed|transactional [--seconds=300] [--enabled=false] [--stalls=false]");
  const output = resolve(args.output);
  const info = await stat(output);
  if (!info.isDirectory() || (info.mode & 0o077)) throw new Error("output directory must already be private");
  const dir = await mkdtemp(join(output, "cell-"));
  const key = randomBytes(16).toString("hex");
  const child = fork(script, ["--child", JSON.stringify({ dir, key, enabled, stalls })], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let stderr = "", closed, full = 0;
  child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-4096); });
  child.on("message", message => { if (message.event === "stats") full = message.full; });
  let timedOut = false;
  const watchdog = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, (seconds + 30) * 1000);
  const ready = await new Promise((resolve, reject) => { child.on("message", m => { if (m.event === "ready") resolve(m); }); child.once("exit", () => reject(new Error("child exited before ready"))); });
  const observedBirth = (await readFile(`/proc/${ready.pid}/stat`, "utf8")).split(") ")[1].split(" ")[19];
  if (ready.birth !== observedBirth) throw new Error("ambiguous process lifetime");
  const ws = new WebSocket(`ws://127.0.0.1:${ready.port}`, { headers: { authorization: `Bearer ${key}` } });
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  let id = 0;
  const pending = new Map();
  ws.on("message", raw => { const reply = JSON.parse(raw); if (reply.id !== undefined) { const item = pending.get(reply.id); if (item) { pending.delete(reply.id); item.resolve(reply); } } });
  function request(method, params = {}) {
    const current = ++id;
    return new Promise(resolve => { pending.set(current, { resolve }); ws.send(JSON.stringify({ id: current, method, params })); });
  }
  function result(reply) { if (reply.error) throw new Error("fixture RPC rejected"); return reply.result; }
  result(await request("hello", { host: "fixture", protocol_version: 1, agentd_version: "fixture" }));
  const session = result(await request("session.upsert", { op: "register", reg_id: "fixture-registration", session: { host: "fixture", name: "fixture", vendor: "other" } })).session;
  result(await request("topic.join", { session_id: session.id, name: "fixture-topic" }));
  const message = { session_id: session.id, idempotency_key: "fixture-replay", message: { from: "", to: [session.handle], body: "synthetic" } };
  const initial = result(await request("message.send", message));
  const expectedMessages = new Map([["fixture-replay", initial.id]]);
  const expectedReads = new Set();
  const plannedKeys = new Set(["fixture-replay"]);
  const observedReplay = new Map();
  let responseViolations = 0;
  const setupCalls = id;
  let boardVersion = 0, latestMessage = initial.id;
  const methods = mix === "transactional" ? ["session.heartbeat"] : ["message.send", "message.send", "message.read", "board.put", "board.get", "inbox.list"];
  const calls = [], probes = [], injections = [], promises = [];
  const perMethod = {};
  let missed = 0, offered = 0, received = 0, failures = 0, count = 0, probeBusy = false, nextStall = 60_000;
  const begin = performance.now();
  const probeTimer = setInterval(async () => {
    if (probeBusy) return;
    probeBusy = true;
    const start = performance.now(), wall_ms = Date.now();
    try { const response = await fetch(`http://127.0.0.1:${ready.port}/`, { signal: AbortSignal.timeout(100) }); await response.text(); probes.push({ wall_ms, elapsed_ms: performance.now() - start, status: response.status, threshold_ms: 100 }); }
    catch { probes.push({ wall_ms, elapsed_ms: performance.now() - start, status: "timeout", threshold_ms: 100 }); }
    finally { probeBusy = false; }
  }, 100);
  const statsTimer = setInterval(() => child.send({ event: "stats" }), 1000);
  const spacing = 1000 / rate;
  for (let arrival = 0; arrival < seconds * rate; arrival++) {
    const due = begin + arrival * spacing;
    await sleep(Math.max(0, due - performance.now()));
    const now = performance.now();
    if (now - due >= spacing) { missed++; continue; }
    if (stalls && injections.length < 10 && now - begin >= nextStall && (rate <= 2 || full > 0)) {
      const phase = ["begin", "body", "commit"][injections.length % 3];
      const injection = { event: "stall", index: injections.length, phase, wall_ms: Date.now() };
      injections.push(injection); child.send(injection); nextStall = now - begin + 10_000;
    }
    const methodIndex = count++;
    const method = methods[methodIndex % methods.length];
    let params;
    if (method === "session.heartbeat") params = { session_id: session.id, state: "active" };
    else if (method === "message.send") params = { ...message, idempotency_key: `message-${Math.floor(methodIndex / methods.length)}` };
    else if (method === "message.read") params = { session_id: session.id, id: latestMessage };
    else if (method === "board.put") params = { session_id: session.id, topic: "fixture-topic", key: "key", body: "synthetic", op_id: `fixture-board-${boardVersion + 1}`, ...(boardVersion ? { if_version: boardVersion } : {}) };
    else if (method === "board.get") params = { session_id: session.id, topic: "fixture-topic" };
    else params = { session_id: session.id };
    if (method === "board.put") boardVersion++;
    if (method === "message.send") plannedKeys.add(params.idempotency_key);
    if (method === "message.read") expectedReads.add(params.id);
    offered++; perMethod[method] = (perMethod[method] ?? 0) + 1;
    const started = performance.now(), wall_ms = Date.now();
    promises.push(request(method, params).then(reply => {
      received++;
      if (reply.error) failures++;
      let validated = !reply.error;
      const response = reply.result;
      if (validated && method === "message.send") {
        const replayKey = params.idempotency_key;
        const prior = expectedMessages.get(replayKey);
        const expectedReplay = prior !== undefined;
        validated = typeof response?.id === "string" && response.replayed === expectedReplay && (!prior || prior === response.id) && (prior !== undefined || ![...expectedMessages.values()].includes(response.id))
          && response.deliveries && Object.keys(response.deliveries).length === 1 && response.deliveries[session.id] === "unread";
        if (validated) { expectedMessages.set(replayKey, response.id); latestMessage = response.id; }
        observedReplay.set(replayKey, (observedReplay.get(replayKey) ?? 0) + 1);
      } else if (validated && method === "message.read") {
        validated = response?.message?.id === params.id && response.state === "read";
        if (validated) expectedReads.add(params.id);
      } else if (validated && method === "board.put") {
        validated = response?.entry?.version === (params.if_version ?? 0) + 1 && response.replayed === false;
      } else if (validated && method === "session.heartbeat") validated = response?.ok === true;
      if (!validated) responseViolations++;
      const completed = performance.now();
      calls.push({ method, wall_ms, offered_mono_ms: started, completed_mono_ms: completed, elapsed_ms: completed - started, ok: !reply.error, validated });
    }));
  }
  await sleep(Math.max(0, begin + seconds * 1000 - performance.now()));
  await Promise.race([Promise.all(promises), sleep(5000)]);
  clearInterval(probeTimer); clearInterval(statsTimer);
  // Two ordinary successful drain opportunities after the traffic window.
  await sleep(2100);
  ws.terminate();
  const exitPromise = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
  const terminalPromise = receiveTerminalReport(child);
  child.send({ event: "stop" }, error => { if (error) child.kill("SIGTERM"); });
  const [exit, terminal] = await Promise.all([exitPromise, terminalPromise]);
  if (terminal.ok) closed = terminal.report;
  clearTimeout(watchdog);
  const observed = completionMetrics(calls);
  const records = enabled ? (await readFile(join(dir, "capture.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line)) : [];
  const { PhaseRecordSchema } = await import("../packages/hub/dist/phase-recorder.js");
  for (const record of records) PhaseRecordSchema.parse(record);
  const intervals = new Map(), paired = { dispatch: 0, begin: 0, body: 0, commit: 0 }, starts = { ...paired };
  const completedIntervals = [];
  for (const record of records) if (record.kind === "phase" && record.phase in paired) {
    const key = `${record.dispatch}/${record.tx}/${record.phase}`;
    if (record.edge === "enter") { intervals.set(key, record); starts[record.phase]++; }
    else if (record.edge === "exit" || record.edge === "finally") {
      const start = intervals.get(key);
      if (start) { paired[record.phase]++; completedIntervals.push({ phase: record.phase, start: start.mono_us, end: record.mono_us }); intervals.delete(key); }
    }
  }
  const stallCoverage = (closed?.stallWindows ?? []).map(stall => ({ index: stall.index, phase: stall.phase, paired: completedIntervals.some(interval => interval.phase === stall.phase && interval.start <= stall.start_mono_us && interval.end >= stall.mono_us) }));
  const header = records.find(record => record.kind === "header");
  const report = { version: 1, harnessTerminalProtocol: 2, terminalStatus: terminal.ok ? "received-and-acknowledged" : terminal.reason, node: process.version, rate, mix, seconds, enabled, stalls, qualificationWindow: seconds === 300, dir, lifetime: { pid: ready.pid, birth: ready.birth, verifiedBirth: observedBirth, headerPid: header?.pid, capture: header?.capture }, offered, received, missed, failures, setupCalls, perMethod, offeredRate: offered / seconds, receivedRate: received / seconds, schedule: { start_mono_ms: begin, end_mono_ms: begin + seconds * 1000 }, measurement: observed?.measurement, throughput: observed?.throughput, latency: observed?.latency, exportedBytes: enabled ? (await stat(join(dir, "capture.jsonl"))).size : 0, records: records.length, captureValidated: enabled && records.length > 0, domainExpected: { messages: plannedKeys.size, deliveries: plannedKeys.size, messageKeys: [...expectedMessages.entries()], readIds: [...expectedReads], board_versions: boardVersion, receipts: expectedReads.size, next_seq: plannedKeys.size + 1, replayRequests: [...observedReplay.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0), responseViolations }, starts, paired, stallCoverage, injections, probes, calls, closed, exit, timedOut, stderr, saturation: full > 0 ? "saturated" : "unsaturated", productionQualified: false };
  report.analysis = analyzeCell(report, records);
  await writeFile(join(dir, "result.json"), JSON.stringify(report, null, 2), { flag: "wx", mode: 0o600 });
  console.log(JSON.stringify({ result: join(dir, "result.json"), rate, mix, offered, received, missed, failures, paired, stallCoverage, counters: closed?.counters, exit }));
}
