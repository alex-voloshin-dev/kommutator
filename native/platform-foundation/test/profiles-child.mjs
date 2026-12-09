import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { createPlatformServices } from '../dist/profiles-core.js';
import { acquireLease } from '../index.mjs';

const native = createRequire(import.meta.url)('../dist/foundation-test.node').profiles;
const services = createPlatformServices(native);
const [action, directory, barrier, expected] = process.argv.slice(2);
const key = { namespace: 'recovery', key: 'state' };
const emit = value => process.stdout.write(`${JSON.stringify(value)}\n`);
if (action === 'acl-open') {
  if (expected) native.configureTestDirectory(expected);
  else native.configureTest(barrier, 'pause');
  try { const handle = native.openDirectory(directory); handle.close(); emit({ kind: 'opened' }); }
  catch (error) { emit({ code: error.code }); }
} else if (action === 'initialize') {
  const started = performance.now();
  const outcomes = { busy: 0, conflict: 0 };
  let longestCallMs = 0;
  for (let attempt = 0; attempt < 100; ++attempt) {
    const callStarted = performance.now();
    const out = services.profile.openVerified({ directory, mode: 'fresh' });
    longestCallMs = Math.max(longestCallMs, performance.now() - callStarted);
    if (out.kind === 'busy' || out.kind === 'conflict') {
      outcomes[out.kind]++;
      await delay(5);
      continue;
    }
    if ('profile' in out) {
      emit({ kind: out.kind, descriptor: out.profile.descriptor }); out.profile.close();
    } else emit(out);
    process.exit(0);
  }
  throw new Error(`initialization contention did not settle: ${JSON.stringify({
    attempts: outcomes.busy + outcomes.conflict,
    busy: outcomes.busy,
    conflict: outcomes.conflict,
    elapsed_ms: Math.round(performance.now() - started),
    longest_call_ms: Math.round(longestCallMs),
  })}`);
} else if (action === 'initialize-pause') {
  native.configureTest(barrier, 'pause');
  const out = services.profile.openVerified({ directory, mode: 'fresh' });
  emit({ kind: out.kind });
  if ('profile' in out) out.profile.close();
} else if (action === 'n02-lease') {
  try {
    const lease = acquireLease(directory); emit({ kind: 'held' });
    process.stdin.once('data', () => { lease.close(); process.exit(0); });
  } catch (error) { emit({ code: error.code }); }
} else if (action === 'raw-write') {
  const handle = native.openDirectory(directory);
  try { emit(handle.replaceRecord(key.namespace, key.key, null, new Uint8Array([1]))); }
  catch (error) { emit({ code: error.code }); }
  finally { handle.close(); }
} else {
  const opened = services.profile.openVerified({ directory, mode: 'existing' });
  if (!('profile' in opened)) { emit(opened); process.exit(0); }
  const profile = opened.profile;
  try {
    if (action === 'n03-lease') {
      const out = services.lease.tryAcquire(profile, 'daemon'); emit({ kind: out.kind });
      if (out.kind === 'held') {
        process.stdin.once('data', () => { out.lease.close(); profile.close(); process.exit(0); });
        await new Promise(resolve => process.on('exit', resolve));
      }
    } else if (action === 'read') {
      if (barrier) native.configureTest(barrier, 'pause');
      const out = services.files.readPrivate(profile, key);
      emit(out.kind === 'present' ? { kind: out.kind, revision: out.revision, bytes: [...out.bytes] } : out);
    } else if (action === 'write') {
      if (barrier) native.configureTest(barrier, 'pause');
      emit(services.files.replaceCAS(profile, key, expected === 'null' ? null : expected, new Uint8Array([2])));
    }
  } finally { profile.close(); }
}
