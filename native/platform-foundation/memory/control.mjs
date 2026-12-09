import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

// Decode bounded bytes, then trim only at a valid UTF-8 boundary. Invalid source bytes
// can expand to three-byte replacement characters, so raw slicing alone is insufficient.
export function boundedUtf8(bytes, maxBytes) {
  const encoded = Buffer.from(bytes.subarray(0, maxBytes).toString('utf8'), 'utf8');
  let end = Math.min(encoded.length, maxBytes);
  if (end < encoded.length) while (end > 0 && (encoded[end] & 0xc0) === 0x80) --end;
  return { text: encoded.subarray(0, end).toString('utf8'), truncated: bytes.length > maxBytes || encoded.length > maxBytes };
}

// No shell, bounded capture, and timeouts are failures even if a diagnostic was emitted.
export function execute(command, args, { cwd, env, timeout = 30_000, maxBytes = 1024 * 1024 } = {}) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 1024 * 1024) throw new Error('Invalid capture limit');
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd, env, timeout, killSignal: 'SIGKILL', maxBuffer: maxBytes,
    shell: false,
  });
  const stdout = boundedUtf8(result.stdout ?? Buffer.alloc(0), maxBytes);
  const stderr = boundedUtf8(result.stderr ?? Buffer.alloc(0), maxBytes);
  return {
    status: result.status, signal: result.signal, error: result.error?.code ?? (performance.now() - started >= timeout ? 'DEADLINE' : stdout.truncated || stderr.truncated ? 'CAPTURE_LIMIT' : null),
    stdout: stdout.text,
    stderr: stderr.text,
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
