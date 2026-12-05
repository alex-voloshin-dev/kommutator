import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

// No shell, bounded capture, and timeouts are failures even if a diagnostic was emitted.
export function execute(command, args, { cwd, env, timeout = 30_000 } = {}) {
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd, env, timeout, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024,
    encoding: 'utf8', shell: false,
  });
  return {
    status: result.status, signal: result.signal, error: result.error?.code ?? (performance.now() - started >= timeout ? 'DEADLINE' : null),
    stdout: (result.stdout ?? '').slice(0, 1024 * 1024),
    stderr: (result.stderr ?? '').slice(0, 1024 * 1024),
  };
}
export function requireSuccess(result) {
  if (result.error || result.signal || result.status !== 0) throw new Error('Diagnostic command failed');
}
export function requireCanary(result) {
  if (result.error || !(result.status !== null && result.status !== 0 || result.signal === 'SIGABRT') ||
      !/ERROR: AddressSanitizer: heap-buffer-overflow/.test(result.stderr) ||
      !/WRITE of size 1/.test(result.stderr)) throw new Error('ASan addon detection control failed');
}
