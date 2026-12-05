import assert from 'node:assert/strict';
import test from 'node:test';
import { execute, requireCanary, requireSuccess } from './control.mjs';
const detected = { status: 1, signal: null, error: null, stdout: '', stderr: 'ERROR: AddressSanitizer: heap-buffer-overflow\nWRITE of size 1' };
test('only a genuine expected failing diagnostic passes the canary gate', () => {
  requireCanary(detected);
  requireCanary({ ...detected, status: null, signal: 'SIGABRT' });
  for (const change of [{ status: 0 }, { error: 'ETIMEDOUT' }, { error: 'ENOBUFS' },
    { status: null, signal: 'SIGKILL' }, { stderr: 'segmentation fault' },
    { stderr: 'ERROR: AddressSanitizer: heap-buffer-overflow\nREAD of size 1' }]) {
    assert.throws(() => requireCanary({ ...detected, ...change }));
  }
});
test('ordinary command failures cannot become qualification', () => {
  requireSuccess({ ...detected, status: 0 });
  for (const change of [{ status: 1 }, { error: 'ENOENT' }, { signal: 'SIGABRT' }]) {
    assert.throws(() => requireSuccess({ ...detected, status: 0, ...change }));
  }
});
test('actual bounded child timeout and output overflow fail closed', () => {
  const slow = execute(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 100 });
  assert.equal(slow.error, 'ETIMEDOUT');
  assert.throws(() => requireSuccess(slow));
  const loud = execute(process.execPath, ['-e', 'process.stdout.write("x".repeat(2*1024*1024))']);
  assert.equal(loud.error, 'ENOBUFS');
  assert.ok(loud.stdout.length <= 1024 * 1024);
  assert.throws(() => requireSuccess(loud));
});
