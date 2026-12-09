import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('target native queued unread bytes retain credits until profile invalidation is reaped', {
  skip: process.platform !== 'darwin' && process.platform !== 'win32' &&
    'Linux synthetic transport cannot prove native target queued-byte behavior',
  timeout: 15000,
}, () => {
  const child = fileURLToPath(new URL('./ipc-regression-child.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [child, 'queued-profile-invalidation'], {
    encoding: 'utf8', timeout: 12000,
  });
  const output = `${result.stdout}\n${result.stderr}`;
  const fixture = result.stdout?.split(/\r?\n/).find(line => line.startsWith('FIXTURE '));
  if (fixture) rmSync(JSON.parse(fixture.slice(8)).directory, { recursive: true, force: true });
  assert.ifError(result.error);
  assert.equal(result.signal, null, output);
  assert.equal(result.status, 0, output);
  assert.match(result.stdout, /REACHED queued-unread-byte-and-completion-credit/);
  assert.match(result.stdout, /REACHED queued unread bytes and held bounded write completion/);
  assert.match(result.stdout, /REACHED reactor-paused-before-invalidation/);
  assert.match(result.stdout, /REACHED native-peer-reaped-before-JS-delivery/);
  assert.match(result.stdout, /REACHED native-credits-released-after-terminal-reap/);
  assert.match(result.stdout, /REACHED queued-unread-profile-terminal-and-reap/);
  assert.match(result.stdout, /PASS queued-profile-invalidation/);
});
