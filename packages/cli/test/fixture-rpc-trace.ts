import { IpcError } from "../src/ipc-client.js";
import { withCleanup } from "./fixture-lifecycle.js";

const methods = new Set(["hello", "ipc.hello", "daemon.runtime", "daemon.status", "hook.poll", "hook.ack", "inbox.list", "whoami", "operation.submit", "operation.status", "message.send", "receipt.mark", "session.upsert", "session.heartbeat", "session.gone", "topic.list", "deliveries.resync", "deliveries.resync.page"]);
const phases = new Set(["ipc-connect", "ipc-hello", "ipc-request"]);
const reasons = new Set(["timeout", "rpc-rejected", "transport-error"]);
type Event = { trace_id: number; lane: "client" | "hub"; method: string; event: "dispatch" | "response" | "failure"; at_ms: number; elapsed_ms?: number; phase?: string; reason?: string };

/** Test-local call ordinals, not wire IDs. Never record params, results or error text. */
export class FixtureRpcTrace {
  private readonly events: Event[] = [];
  private nextId = 1;
  private dropped = 0;
  private readonly started: number;
  constructor(private readonly now: () => number = () => performance.now(), origin?: number) {
    this.started = origin ?? now();
  }
  begin(lane: Event["lane"], method: string): (failure?: { error: unknown }) => void {
    const started = this.now(); const trace_id = this.nextId++;
    const safeMethod = methods.has(method) ? method : "other";
    const add = (event: Event) => {
      if (this.events.length === 64) { this.events.shift(); this.dropped++; }
      this.events.push(event);
    };
    add({ trace_id, lane, method: safeMethod, event: "dispatch", at_ms: started - this.started });
    return (failure?: { error: unknown }) => {
      const error = failure?.error;
      const at = this.now();
      const diagnostic = error instanceof IpcError ? error.diagnostic : undefined;
      add({ trace_id, lane, method: safeMethod, event: failure === undefined ? "response" : "failure", at_ms: at - this.started, elapsed_ms: at - started,
        ...(diagnostic && phases.has(diagnostic.phase) ? { phase: diagnostic.phase } : {}),
        ...(diagnostic && reasons.has(diagnostic.reason) ? { reason: diagnostic.reason } : {}),
      });
    };
  }
  async call<T>(lane: Event["lane"], method: string, run: () => Promise<T>): Promise<T> {
    const finish = this.begin(lane, method);
    try { const result = await run(); finish(); return result; }
    catch (error) { finish({ error }); throw error; }
  }
  snapshot() { return { event: "operation-fixture-failure", id_scope: "test-local-call-ordinal", dropped: this.dropped, events: this.events.map(event => ({ ...event })) }; }
}

export async function tracedFixture(trace: FixtureRpcTrace, body: () => Promise<void>, cleanup: () => Promise<void>, report = (value: unknown) => console.error(JSON.stringify(value))): Promise<void> {
  await withCleanup(async () => {
    try { await body(); }
    catch (error) {
      // Capture before teardown can release a delayed reply or mutate the evidence.
      try { report(trace.snapshot()); } catch { /* Reporting must not replace the original failure. */ }
      throw error;
    }
  }, cleanup);
}
