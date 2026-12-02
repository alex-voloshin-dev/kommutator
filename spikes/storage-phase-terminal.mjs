// Qualification IPC only. A successful send callback is not a parent receipt.
import { randomBytes } from "node:crypto";
const MAX_BYTES = 4 * 1024 * 1024;
function timeout(value) {
  if (!Number.isInteger(value) || value < 1 || value > 5000) throw new Error("invalid terminal timeout");
  return value;
}

export function sendTerminalReport(report, { timeoutMs = 5000 } = {}) {
  timeout(timeoutMs);
  if (report?.event !== "closed" || Buffer.byteLength(JSON.stringify(report)) > MAX_BYTES) return Promise.reject(new Error("invalid terminal report"));
  const id = randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = error => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      process.off("message", message);
      process.off("disconnect", disconnected);
      if (error) reject(error); else resolve();
    };
    const message = value => { if (value?.event === "terminal-ack" && value.id === id) finish(); };
    const disconnected = () => finish(new Error("terminal channel disconnected"));
    const timer = setTimeout(() => finish(new Error("terminal acknowledgement expired")), timeoutMs);
    process.on("message", message);
    process.once("disconnect", disconnected);
    try {
      if (!process.connected || !process.send) { disconnected(); return; }
      process.send({ event: "terminal-report", id, report }, error => { if (error) finish(error); });
    } catch (error) { finish(error); }
  });
}

/** Resolves once a complete terminal report is received, or with explicit bounded failure. */
export function receiveTerminalReport(child, { timeoutMs = 5000 } = {}) {
  timeout(timeoutMs);
  return new Promise(resolve => {
    let done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.off("message", message);
      child.off("close", closed);
      resolve(result);
    };
    const closed = () => finish({ ok: false, reason: "closed-without-terminal-report" });
    const message = value => {
      if (value?.event !== "terminal-report") return;
      if (typeof value.id !== "string" || !/^[0-9a-f]{32}$/.test(value.id) || value.report?.event !== "closed" || Buffer.byteLength(JSON.stringify(value.report)) > MAX_BYTES) {
        finish({ ok: false, reason: "invalid-terminal-report" }); return;
      }
      // Receipt is established by this handler, never by child send return/callback.
      try {
        child.send({ event: "terminal-ack", id: value.id }, error => {
          if (error) finish({ ok: false, reason: "terminal-ack-send-failed" });
          else finish({ ok: true, report: value.report });
        });
      } catch { finish({ ok: false, reason: "terminal-ack-send-failed" }); }
    };
    const timer = setTimeout(() => finish({ ok: false, reason: "terminal-report-expired" }), timeoutMs);
    child.on("message", message);
    child.once("close", closed);
  });
}
