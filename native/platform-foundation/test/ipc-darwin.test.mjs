import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('Darwin socket backend enforces ACL, pathname, inode and ancillary boundaries', {
  skip: process.platform !== 'darwin',
  timeout: 30_000,
}, () => {
  const executable = fileURLToPath(new URL('../dist/ipc-darwin-fixture', import.meta.url));
  const result = spawnSync(executable, [], {
    encoding: 'utf8', timeout: 20_000, maxBuffer: 128 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const lines = result.stdout.split(/\r?\n/);
  for (const marker of [
    'absent ACL accepted; explicit grant, stored zero ACL and permissive mode refused',
    'occupied paths and foreign inode are never unlinked',
    'held-directory substitution and overlong socket pathname refused',
    'SCM_RIGHTS refused without retaining the received descriptor',
  ]) assert.ok(lines.includes(`PASS ${marker}`), `Missing positive witness: ${marker}`);
});
