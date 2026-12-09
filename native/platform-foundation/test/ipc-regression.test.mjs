import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
for (const mode of ['auth-credit', 'admission-expiry', 'completion-cancel', 'completion-expiry', 'readiness-invalidation',
  'slot-ownership', 'recheck-retirement', 'eof-closure', 'worker-expiry', 'worker-cancel', 'connection-capacity', 'byte-ledger', 'completion-capacity', 'control-capacity', 'recheck-owned-timeout', 'recheck-owned-cancel']) {
  test(`native review regression: ${mode}`, { timeout: 40000 }, () => {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./ipc-regression-child.mjs', import.meta.url)), mode],
      { encoding: 'utf8', timeout: 35000 });
    const fixture = result.stdout?.split(/\r?\n/).find(line => line.startsWith('FIXTURE '));
    if (fixture) rmSync(JSON.parse(fixture.slice(8)).directory, { recursive: true, force: true });
    assert.ifError(result.error && new Error(`${result.error.message}\n${result.stdout}\n${result.stderr}`)); assert.equal(result.signal, null, `${result.stdout}\n${result.stderr}`);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.ok(result.stdout.includes(`PASS ${mode}`));
  });
}
