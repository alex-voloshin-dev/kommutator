import { performance } from "node:perf_hooks";
import { startPhaseDiagnostics, PhaseExporter } from "../../dist/phase-exporter.js";
import { PhaseRecorder } from "../../dist/phase-recorder.js";
import { createConformanceHarness } from "../../dist/testing.js";
import { createHubServer } from "../../dist/server.js";
const [mode, path] = process.argv.slice(2);
const start = performance.now();
const report = event => process.send?.({ event, elapsed: performance.now() - start });
let stop;
let recorder;
if (mode.startsWith("delayed")) {
  recorder = new PhaseRecorder(false);
  let writes = 0;
  const exporter = new PhaseExporter(recorder, async () => {
    writes++;
    report(`write-${writes}`);
    await new Promise(resolve => setTimeout(resolve, 120));
  }, async () => report("diagnostic-close"));
  exporter.start("0.19.2");
  stop = () => exporter.stop();
  if (mode === "delayed-ordinary") {
    await new Promise(resolve => setTimeout(resolve, 150));
    exporter.drain();
  }
} else {
  const diagnostics = startPhaseDiagnostics({ KOM_HUB_PHASE_DIAGNOSTICS: "1", KOM_HUB_PHASE_DIAGNOSTICS_FILE: path }, path + ".db", "0.19.2");
  recorder = diagnostics.recorder;
  stop = diagnostics.stop;
  if (mode === "startup") stop();
  if (mode !== "startup") {
    const deadline = performance.now() + 1500;
    while (!recorder.token()) {
      if (performance.now() > deadline) throw new Error("header did not complete");
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  }
}
const harness = createConformanceHarness({ phases: recorder });
const server = createHubServer({ db: harness.db, key: "0123456789abcdef", runtime: harness.runtime });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
if (mode === "crash") {
  const prepare = harness.db.prepare.bind(harness.db);
  harness.db.prepare = sql => {
    report("stall-entered");
    const begin = performance.now();
    while (performance.now() - begin < 5000) { /* parent kills this disposable fixture */ }
    return prepare(sql);
  };
}
harness.runtime.dispatch('{"id":1,"method":"status"}', {});
stop();
await new Promise(resolve => server.close(resolve));
harness.close();
report("domain-close");
process.channel?.unref();
