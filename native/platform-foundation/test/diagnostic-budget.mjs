import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

// Sync launch can delay timer delivery. Monotonic checks, not timers, decide success.
export function diagnosticBudget(totalMs = 12_000, commandMs = 5000) {
  if (![totalMs, commandMs].every(value => Number.isSafeInteger(value) && value > 0 && value <= 60_000)) {
    throw new Error('Invalid diagnostic budget');
  }
  const deadline = performance.now() + totalMs;
  function check() {
    if (performance.now() >= deadline) throw new Error('Diagnostic monotonic deadline exceeded');
  }
  return {
    check,
    run(command, args) {
      check();
      return spawnSync(command, args, {
        encoding: 'utf8', timeout: Math.max(1, Math.ceil(Math.min(commandMs, deadline - performance.now()))),
        killSignal: 'SIGKILL', maxBuffer: 8192, shell: false,
      });
    },
  };
}
