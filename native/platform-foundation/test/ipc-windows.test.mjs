import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('Windows native pipe backend owns completions, retained instances and finite capacity', {
  skip: process.platform !== 'win32',
  timeout: 60_000,
}, () => {
  const executable = fileURLToPath(new URL('../dist/ipc-windows-fixture.exe', import.meta.url));
  const result = spawnSync(executable, [], {
    encoding: 'utf8', timeout: 45_000, maxBuffer: 128 * 1024, windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const lines = result.stdout.split(/\r?\n/);
  for (const marker of [
    'explicit protected pipe ACL and byte-mode configuration',
    'client before posting, PID witnesses, transfer and first recycle',
    'posted accept, concurrent instance, first-instance collision and reuse',
    'pending accept cancellation drains before recycling',
    '256-handle ceiling and active peer behind 64 idle peers',
    '64-operation ceiling, late cancellation completion and final first close',
    'defensive cleanup drains pending completion with caller buffer retained',
  ]) assert.ok(lines.includes(`PASS ${marker}`), `Missing positive witness: ${marker}`);
  assert.match(result.stdout, /OBSERVED pipe-input=\d+ pipe-output=\d+ client-mask=\d+/);
});
