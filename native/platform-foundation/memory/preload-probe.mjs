// Diagnostic-only A/B evidence. Never imported by production or ordinary fixtures.
import { createHash } from 'node:crypto';
import { openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function environmentEvidence(env) {
  return Object.fromEntries(['DYLD_INSERT_LIBRARIES', 'ASAN_OPTIONS'].map(key => {
    const value = env[key];
    if (value === undefined) return [key, { present: false }];
    if (typeof value !== 'string' || Buffer.byteLength(value) > 16384) throw new Error('Oversized preload metadata');
    return [key, { present: true, bytes: Buffer.byteLength(value),
      sha256: createHash('sha256').update(value).digest('hex') }];
  }));
}
export function verifiedRuntime(path, expectedHash) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096 || /[:\r\n\0]/.test(path) ||
      !/^[a-f0-9]{64}$/.test(expectedHash)) throw new Error('Invalid runtime provenance');
  const fd = openSync(path, 'r');
  try {
    const initial = fstatSync(fd);
    const size = initial.size;
    if (size <= 0 || size > 64 * 1024 * 1024 || !initial.isFile()) throw new Error('Runtime exceeds diagnostic bound');
    const bytes = Buffer.alloc(size + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null);
      if (count === 0) break;
      used += count;
    }
    if (used !== size || fstatSync(fd).size !== size ||
        createHash('sha256').update(bytes.subarray(0, used)).digest('hex') !== expectedHash) {
      throw new Error('Runtime hash mismatch');
    }
  } finally { closeSync(fd); }
  return path;
}
export function childEnvironment(mode, env, runtime) {
  if (!['default', 'explicit'].includes(mode)) throw new Error('Invalid preload mode');
  return mode === 'default' ? { ...env } : { ...env, DYLD_INSERT_LIBRARIES: runtime };
}
async function main() {
  const [mode, addon, runtime, expectedHash] = process.argv.slice(2);
  if (mode === 'child') {
    if (!process.send) throw new Error('Missing diagnostic IPC');
    process.send({ ready: true, environment: environmentEvidence(process.env) }, error => {
      if (error) throw error;
      createRequire(import.meta.url)(addon).fault();
    });
    return;
  }
  if (process.argv.length !== 6 || !isAbsolute(addon)) throw new Error('Invalid diagnostic arguments');
  verifiedRuntime(runtime, expectedHash);
  const parentEnvironment = environmentEvidence(process.env);
  const env = childEnvironment(mode, process.env, runtime);
  const suppliedEnvironment = environmentEvidence(env);
  const child = fork(fileURLToPath(import.meta.url), ['child', addon], {
    env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let metadata; let failed = false; let captured = 0;
  const stop = () => { failed = true; child.kill('SIGKILL'); };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
    captured += chunk.length;
    if (captured > 65536) stop();
  });
  const timer = setTimeout(stop, 10_000);
  child.on('error', stop);
  child.on('message', value => {
    // Only our fixed child schema is accepted; no general environment dump.
    if (metadata || JSON.stringify(value).length > 2048 || value?.ready !== true) stop();
    else metadata = value;
  });
  child.on('close', (status, signal) => {
    clearTimeout(timer);
    if (failed || !metadata || status === 0 || !(Number.isInteger(status) || signal === 'SIGABRT')) {
      process.exitCode = 1; return;
    }
    console.log(JSON.stringify({ mode, parentEnvironment, suppliedEnvironment,
      childEnvironment: metadata.environment, ready: true, childStatus: status, childSignal: signal }));
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
