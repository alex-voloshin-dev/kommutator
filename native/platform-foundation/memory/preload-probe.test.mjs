import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { environmentEvidence, childEnvironment, verifiedRuntime } from './preload-probe.mjs';
import { execute, requireSuccess } from './control.mjs';

test('preload metadata is allowlisted, byte bounded and never reveals environment values', () => {
  const env = { DYLD_INSERT_LIBRARIES: '/private/runtime', ASAN_OPTIONS: 'private', SECRET: 'never' };
  const evidence = environmentEvidence(env);
  assert.equal(JSON.stringify(evidence).includes('private'), false);
  assert.deepEqual(Object.keys(evidence), ['DYLD_INSERT_LIBRARIES', 'ASAN_OPTIONS']);
  assert.deepEqual(environmentEvidence({}).DYLD_INSERT_LIBRARIES, { present: false });
  assert.equal(evidence.DYLD_INSERT_LIBRARIES.bytes, Buffer.byteLength(env.DYLD_INSERT_LIBRARIES));
  assert.throws(() => environmentEvidence({ ASAN_OPTIONS: 'é'.repeat(8193) }));
});
test('explicit child receives only fixed runtime override without changing parent or ASan policy', () => {
  const env = { DYLD_INSERT_LIBRARIES: '/old', ASAN_OPTIONS: 'halt_on_error=1', OTHER: 'same' };
  assert.deepEqual(childEnvironment('default', env, '/verified'), env);
  assert.deepEqual(childEnvironment('explicit', env, '/verified'), { ...env, DYLD_INSERT_LIBRARIES: '/verified' });
  assert.equal(env.DYLD_INSERT_LIBRARIES, '/old');
  assert.throws(() => childEnvironment('fallback', env, '/verified'));
});
test('runtime provenance rejects mismatches; real probe records child failure without raw environment', t => {
  const dir = mkdtempSync(join(tmpdir(), 'preload-control-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runtime = join(dir, 'runtime'); const addon = join(dir, 'control.cjs');
  writeFileSync(runtime, 'test-only provenance bytes');
  writeFileSync(addon, 'exports.fault=()=>process.exit(23);');
  const hash = createHash('sha256').update('test-only provenance bytes').digest('hex');
  // Windows colon-bearing drive paths are outside this Darwin-only runtime contract.
  if (process.platform === 'win32') {
    assert.throws(() => verifiedRuntime(runtime, hash)); return;
  }
  assert.equal(verifiedRuntime(runtime, hash), runtime);
  assert.throws(() => verifiedRuntime(runtime, '0'.repeat(64)));
  // The synthetic runtime is provenance bytes, not a loadable dylib. Explicit loading
  // is tested only by the actual target diagnostic; selection is covered above.
  for (const mode of ['default']) {
    const result = execute(process.execPath, [fileURLToPath(new URL('./preload-probe.mjs', import.meta.url)),
      mode, addon, runtime, hash], { timeout: 5000 });
    requireSuccess(result);
    const outcome = JSON.parse(result.stdout);
    assert.equal(outcome.childStatus, 23);
    assert.equal(outcome.ready, true);
    assert.equal(JSON.stringify(outcome).includes(runtime), false);
    assert.deepEqual(outcome.suppliedEnvironment, outcome.parentEnvironment);
  }
});
