import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const child = fileURLToPath(new URL('./ipc-client-ready-child.mjs', import.meta.url));
for (const mode of ['missing-ready', 'invalid-ready', 'delayed-ready']) {
  test(`native client rejects ${mode} from raw target server`, {
    skip: process.platform !== 'darwin' && process.platform !== 'win32' &&
      'Linux synthetic transport cannot prove native target READY behavior',
    timeout: 15000,
  }, () => {
    const result = spawnSync(process.execPath, [child, mode], { encoding: 'utf8', timeout: 12000 });
    const output = `${result.stdout}\n${result.stderr}`;
    assert.ifError(result.error);
    assert.equal(result.signal, null, output);
    assert.equal(result.status, 0, output);
    assert.match(result.stdout, new RegExp(`PASS ${mode} rejected after verified raw client confirmation`));
  });
}
