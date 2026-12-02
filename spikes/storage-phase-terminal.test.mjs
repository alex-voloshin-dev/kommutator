import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { performance } from "node:perf_hooks";
import { receiveTerminalReport } from "./storage-phase-terminal.mjs";
function child(mode, size) {
  const process = fork(new URL("./fixtures/storage-phase-terminal-child.mjs", import.meta.url), [mode, ...(size ? [String(size)] : [])], { stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let output = "";
  process.stdout.on("data", chunk => { output += String(chunk); });
  process.stderr.on("data", chunk => { output += String(chunk); });
  const watchdog = setTimeout(() => process.kill("SIGKILL"), 3000);
  const closed = new Promise(resolve => process.once("exit", (code, signal) => { clearTimeout(watchdog); setImmediate(() => resolve({ code, signal, output })); }));
  return { process, closed };
}

test("large report reaches the parent before a matching ACK permits clean child exit", async () => {
  const { process, closed } = child("large");
  const received = receiveTerminalReport(process, { timeoutMs: 2500 });
  process.on("message", value => {
    if (value.event !== "ready") return;
    process.send({ event: "go" });
    // Hold reads after child startup, while its terminal write is in flight.
    const deadline = performance.now() + 30;
    while (performance.now() < deadline) { /* controlled scheduling delay */ }
  });
  const result = await received;
  assert.equal(result.ok, true);
  assert.equal(result.report.payload.length, 1048576);
  assert.deepEqual(await closed, { code: 0, signal: null, output: "acknowledged\n" });
});
for (const mode of ["missing-ack", "wrong-ack", "disconnect"]) test(`${mode} cannot become successful terminal acknowledgement`, async () => {
  const { process, closed } = child(mode, 262144);
  process.on("message", value => {
    if (value.event !== "terminal-report") return;
    if (mode === "wrong-ack") process.send({ event: "terminal-ack", id: "wrong" });
    if (mode === "disconnect") process.disconnect();
  });
  const result = await closed;
  assert.equal(result.code, 1);
  assert.equal(result.signal, null);
  assert.match(result.output, mode === "disconnect" ? /channel disconnected/ : /acknowledgement expired/);
  assert.doesNotMatch(result.output, /acknowledged/);
});
test("parent report wait expires without hanging or fabricating a report", async () => {
  const { process, closed } = child("silent");
  const result = await receiveTerminalReport(process, { timeoutMs: 50 });
  assert.deepEqual(result, { ok: false, reason: "terminal-report-expired" });
  assert.equal((await closed).code, 0);
});
test("clean child exit without a terminal report remains explicit failure", async () => {
  const { process, closed } = child("exit");
  assert.deepEqual(await receiveTerminalReport(process), { ok: false, reason: "closed-without-terminal-report" });
  assert.equal((await closed).code, 0);
});

test("oversized terminal reports fail before sending and do not wait indefinitely", async () => {
  const { process, closed } = child("oversize", 4 * 1024 * 1024);
  let messages = 0;
  process.on("message", () => { messages++; });
  const result = await closed;
  assert.equal(result.code, 1);
  assert.equal(messages, 0);
  assert.match(result.output, /invalid terminal report/);
});
