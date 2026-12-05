import type { FixtureHelloTrace } from "./fixture-hello-trace.js";
import { readHookObservations } from "../src/hook-observations.js";
import { withCleanup } from "./fixture-lifecycle.js";
import { FixtureRpcTrace } from "./fixture-rpc-trace.js";

/** Only read validated, bounded local observations; never include their root hashes. */
export async function tracedHookFixture(trace: FixtureRpcTrace, home: () => string | undefined,
  body: () => Promise<void>, cleanup: () => Promise<void>,
  report = (value: unknown) => console.error(JSON.stringify(value)),
  hello?: () => ReturnType<FixtureHelloTrace["snapshot"]>): Promise<void> {
  await withCleanup(async () => {
    try { await body(); }
    catch (error) {
      try {
        // Freeze RPC evidence before asynchronous observation reads or teardown complete calls.
        const rpc = trace.snapshot();
        const helloPhases = hello?.();
        const directory = home();
        const observations = directory === undefined ? [] : await readHookObservations(undefined, directory);
        report({ ...rpc, event: "hook-fixture-failure", ...(helloPhases ? { hello_phases: helloPhases } : {}), observations: observations.map(({ event, outcome, at, phase, reason }) => ({
          event, outcome, at, ...(phase === undefined ? {} : { phase }), ...(reason === undefined ? {} : { reason }),
        })) });
      } catch { /* Diagnostic failure must not replace the original assertion/setup failure. */ }
      throw error;
    }
  }, cleanup);
}
