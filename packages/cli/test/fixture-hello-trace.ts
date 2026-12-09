import { HELLO_IPC_PHASES, type HelloObserver, type HelloPhaseEnd } from "@kommutator/agentd/hello-observer";
import { Projects, type DaemonCore, type Registry } from "@kommutator/agentd";
import { Results } from "@kommutator/protocol";

export const HELLO_PHASES = [...HELLO_IPC_PHASES, "daemon-hello", "daemon-flush", "process-birth",
  "project-key", "registration-result", "registry-transaction", "registry-begin", "registry-body", "registry-commit"] as const;
type Phase = typeof HELLO_PHASES[number];
type Event = { span: number; phase: Phase; edge: "begin" | "end" | "failure"; at_ms: number; budget_ms?: number };
// daemon.status also schedules a retirement flush before hook hello and whoami flushes.
export const COLD_HELLO_COVERAGE = {
  "client-hello-timeout": 0, "client-connect": 2, "client-hello-wait": 2, "client-hello-receive": 2,
  "server-hello-dispatch": 2, "server-hello-reply": 2, "daemon-hello": 2,
  "daemon-flush": 3, "process-birth": 2, "project-key": 1, "registration-result": 1,
  "registry-transaction": 2, "registry-begin": 2, "registry-body": 2, "registry-commit": 2,
} satisfies Partial<Record<Phase, number>>;

/** Test-only sink. Payloads and real identifiers never enter the event interface. */
export class FixtureHelloTrace {
  private events: Event[] = [];
  private serial = 0;
  private dropped = 0;
  private invalid = 0;
  private readonly started: number;
  constructor(private readonly now: () => number = () => performance.now(), private readonly capacity = 256, origin?: number) {
    this.started = origin ?? now();
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 256) throw new Error("invalid trace capacity");
  }
  readonly observer: HelloObserver = (phase, budget) => this.begin(phase, budget);
  begin(phase: string, budget?: number): HelloPhaseEnd {
    if (!HELLO_PHASES.some(value => value === phase) ||
      (budget !== undefined && (!Number.isFinite(budget) || budget < 0 || budget > 60_000))) {
      this.invalid++;
      return () => {};
    }
    const safePhase = HELLO_PHASES.find(value => value === phase);
    if (!safePhase) throw new Error("unreachable phase");
    const span = ++this.serial;
    this.add({ span, phase: safePhase, edge: "begin", at_ms: this.time(), ...(budget === undefined ? {} : { budget_ms: budget }) });
    let finished = false;
    return edge => {
      if (finished) { this.invalid++; return; }
      finished = true;
      this.add({ span, phase: safePhase, edge, at_ms: this.time() });
    };
  }
  private time(): number {
    const value = this.now() - this.started;
    if (!Number.isFinite(value) || value < 0) { this.invalid++; return 0; }
    return value;
  }
  private add(event: Event): void {
    if (this.events.length === this.capacity) { this.events.shift(); this.dropped++; }
    this.events.push(event);
  }
  sync<T>(phase: Phase, run: () => T): T {
    const finish = this.begin(phase);
    try { const value = run(); finish("end"); return value; }
    catch (error) { finish("failure"); throw error; }
  }
  async async<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
    const finish = this.begin(phase);
    try { const value = await run(); finish("end"); return value; }
    catch (error) { finish("failure"); throw error; }
  }
  snapshot(expected: Partial<Record<Phase, number>> = {}) {
    const counts = Object.fromEntries(HELLO_PHASES.map(phase => [phase, {
      begin: this.events.filter(event => event.phase === phase && event.edge === "begin").length,
      end: this.events.filter(event => event.phase === phase && event.edge === "end").length,
      failure: this.events.filter(event => event.phase === phase && event.edge === "failure").length,
    }]));
    const mismatched = HELLO_PHASES.filter(phase => {
      const count = expected[phase]; const seen = counts[phase];
      return count !== undefined && (!seen || seen.begin !== count || seen.end !== count || seen.failure !== 0);
    });
    const pending = this.events.filter(event => event.edge === "begin" && !this.events.some(other => other.span === event.span && other.edge !== "begin")).length;
    const failed = this.events.filter(event => event.edge === "failure").length;
    const expectedChecked = Object.keys(expected).length > 0;
    return { clock_domain: "fixture-process-monotonic", id_scope: "test-local-phase-ordinal", dropped: this.dropped, invalid: this.invalid,
      coverage: { complete: expectedChecked && this.dropped === 0 && this.invalid === 0 && pending === 0 && failed === 0 && mismatched.length === 0,
        expected_checked: expectedChecked, pending, failed, mismatched, counts }, events: this.events.map(event => ({ ...event })) };
  }
}

/** Wrap actual bundled exports/instances, never private methods or a second source copy. */
export function instrumentHelloFixture(core: DaemonCore, trace: FixtureHelloTrace): () => void {
  const request = core.request;
  const flush = core.flush;
  const transaction = core.registry.transaction;
  const key = Projects.prototype.key;
  const parse = Results["session.upsert"].parse;
  core.request = function(peer, method, value) {
    return method === "ipc.hello" ? trace.async("daemon-hello", () => request.call(this, peer, method, value))
      : request.call(this, peer, method, value);
  };
  core.flush = function() { return trace.async("daemon-flush", () => flush.call(this)); };
  Projects.prototype.key = function(...args) { return trace.async("project-key", () => key.apply(this, args)); };
  Results["session.upsert"].parse = (...args) => trace.sync("registration-result", () => parse(...args));
  const runTransaction: Registry["transaction"] = transaction.bind(core.registry);
  core.registry.transaction = function<T>(run: () => T): T {
    return trace.sync("registry-transaction", () => {
      const begin = trace.begin("registry-begin");
      let entered = false;
      let commit: HelloPhaseEnd | undefined;
      try {
        const value = runTransaction(() => {
          entered = true; begin("end");
          const result = trace.sync("registry-body", run);
          commit = trace.begin("registry-commit");
          return result;
        });
        commit?.("end");
        return value;
      } catch (error) {
        if (!entered) begin("failure");
        commit?.("failure");
        throw error;
      }
    });
  };
  return () => {
    core.request = request; core.flush = flush; core.registry.transaction = transaction;
    Projects.prototype.key = key; Results["session.upsert"].parse = parse;
  };
}
