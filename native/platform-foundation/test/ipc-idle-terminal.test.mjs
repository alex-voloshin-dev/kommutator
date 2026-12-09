import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const child = fileURLToPath(new URL('./ipc-native-child.mjs', import.meta.url));
for (const mode of ['idle-profile-terminal', 'idle-eof-terminal']) {
  const marker = mode === 'idle-profile-terminal' ? 'idle-profile' : 'idle-eof';
  test(`target native ${mode} without a pending read`, {
    skip: process.platform !== 'darwin' && process.platform !== 'win32' &&
      'Linux synthetic transport cannot prove target idle EOF behavior',
    timeout: 15000,
  }, () => {
    const result = spawnSync(process.execPath, [child, mode], {
      encoding: 'utf8', timeout: 12000,
      env: { ...process.env, KOM_NATIVE_FIXTURE_ADDON: 'foundation.node' },
    });
    const output = `${result.stdout}\n${result.stderr}`;
    assert.ifError(result.error);
    assert.equal(result.signal, null, output);
    assert.equal(result.status, 0, output);
    assert.match(result.stdout, new RegExp(`PASS ${marker} pair open with no pending read`));
    assert.match(result.stdout, new RegExp(`PASS ${marker} terminal and admission fence`));
    assert.match(result.stdout, /PASS final-close/);
  });
}
