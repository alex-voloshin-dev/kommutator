/** In-process diagnostic seam; no logging, wire fields or observer is enabled by default. */
export const HELLO_IPC_PHASES = [
  "client-connect", "client-hello-wait", "client-hello-timeout", "client-hello-receive",
  "server-hello-dispatch", "server-hello-reply",
] as const;
export type HelloIpcPhase = typeof HELLO_IPC_PHASES[number];
export type HelloPhaseEnd = (edge: "end" | "failure") => void;
export type HelloObserver = (phase: HelloIpcPhase, budgetMs?: number) => HelloPhaseEnd | undefined;

/** Observer failures cannot change transport behavior, even when completing a span. */
export function beginHelloPhase(observer: HelloObserver | undefined, phase: HelloIpcPhase,
  budgetMs?: number): HelloPhaseEnd | undefined {
  if (!observer) return undefined;
  try {
    const end = observer(phase, budgetMs);
    if (!end) return undefined;
    let finished = false;
    return edge => {
      if (finished) return;
      finished = true;
      try { end(edge); } catch { /* Diagnostics are not authority. */ }
    };
  } catch { return undefined; }
}
