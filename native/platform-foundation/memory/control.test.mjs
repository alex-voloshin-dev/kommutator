import assert from 'node:assert/strict';
import test from 'node:test';
import { execute, requireCanary, requireSuccess, boundedUtf8 } from './control.mjs';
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

test('multibyte overflow remains within the stored UTF-8 byte budget', () => {
  for (const stream of ['stdout', 'stderr']) {
    const result = execute(process.execPath, ['-e', `process.${stream}.write("€".repeat(65536))`], { maxBytes: 65536 });
    assert.ok(['ENOBUFS', 'CAPTURE_LIMIT'].includes(result.error));
    assert.ok(Buffer.byteLength(result[stream], 'utf8') <= 65536);
    assert.throws(() => requireSuccess(result));
  }
});
test('invalid UTF-8 and partial boundaries never expand retained output past the byte limit', () => {
  for (const bytes of [Buffer.from([0xff, 0xff, 0xff]), Buffer.from('€€'), Buffer.from('😀😀')]) {
    for (let limit = 1; limit <= 7; limit++) {
      const result = boundedUtf8(bytes, limit);
      assert.ok(Buffer.byteLength(result.text, 'utf8') <= limit);
      assert.equal(Buffer.from(result.text).toString('utf8'), result.text);
    }
  }
  const actual = execute(process.execPath, ['-e', 'process.stdout.write(Buffer.from([255,255,255]))'], { maxBytes: 3 });
  assert.equal(actual.error, 'CAPTURE_LIMIT');
  assert.ok(Buffer.byteLength(actual.stdout) <= 3);
  assert.throws(() => requireSuccess(actual));
});
