import { sendTerminalReport } from "../storage-phase-terminal.mjs";
const [mode, size = "1048576"] = process.argv.slice(2);
if (mode === "exit") process.exitCode = 0;
else if (mode === "silent") {
  process.on("disconnect", () => {});
  setTimeout(() => { if (process.connected) process.disconnect(); }, 400);
} else {
  try {
    if (mode === "large") {
      process.send({ event: "ready" });
      await new Promise(resolve => process.once("message", resolve));
    }
    await sendTerminalReport({ event: "closed", payload: "x".repeat(Number(size)) }, { timeoutMs: mode === "large" ? 2000 : 150 });
    process.stdout.write("acknowledged\n");
  } catch (error) {
    process.stdout.write(`${error.message}\n`);
    process.exitCode = 1;
  } finally { if (process.connected) process.disconnect(); }
}
