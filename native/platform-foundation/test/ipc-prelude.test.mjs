import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const child = fileURLToPath(new URL('./ipc-prelude-child.mjs', import.meta.url));
for (const mode of ['oversized-length', 'zero-length', 'trickle', 'wrong-version', 'wrong-role',
  'wrong-profile', 'wrong-pid', 'wrong-birth', 'bad-nonce', 'noncanonical-json',
  'wrong-confirm', 'fragmented-confirm-data']) {
  test(`target native prelude: ${mode}`, {
    skip: process.platform !== 'darwin' && process.platform !== 'win32' &&
      'Linux synthetic transport cannot prove target OS prelude behavior',
    timeout: 15000,
  }, () => {
    const result = spawnSync(process.execPath, [child, mode], { encoding: 'utf8', timeout: 12000 });
    const output = `${result.stdout}\n${result.stderr}`;
    assert.ifError(result.error);
    assert.equal(result.signal, null, output);
    assert.equal(result.status, 0, output);
    assert.match(result.stdout, /PASS raw target connection established/);
    assert.match(result.stdout, mode === 'fragmented-confirm-data' ?
      /PASS confirmation and application bytes coalesced/ :
      new RegExp(`PASS ${mode} raw peer closed without published connection`));
  });
}
