import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
const child = fileURLToPath(new URL('./ipc-native-child.mjs', import.meta.url));
for (const [mode, marker] of [
  ['import-only', 'import-only'], ['failed-connect', 'failed-connect'],
  ['roundtrip', 'transfer-and-witness'], ['lease-close', 'lease-close-idle-invalidation'],
  ['profile-close', 'profile-close-idle-invalidation'], ['eof-drain', 'preceding-data-before-eof'],
  ['frame-owner', 'frame-newline-and-exclusive-owner'],
]) test(`native reactor process: ${mode}`, { timeout: 15000 }, () => {
  const result = spawnSync(process.execPath, [child, mode], { encoding: 'utf8', timeout: 10000 });
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.error) {
    const markers = ['PASS listener-ready', 'PASS peer-prelude', 'PASS transfer-and-witness',
      'PASS final-close'].filter(value => result.stdout?.includes(value));
    assert.fail(`native child ${mode} failed: ${result.error.code ?? 'unknown'}; reached=${markers.join(',') || 'none'}`);
  }
  assert.equal(result.signal, null, output);
  assert.equal(result.status, 0, output);
  assert.ok(result.stdout.includes(`PASS ${marker}`));
});
test('production Linux addon cannot enable synthetic transport by environment', { skip: process.platform !== 'linux' }, () => {
  const result = spawnSync(process.execPath, [child, 'unsupported'], {
    encoding: 'utf8', timeout: 10000, env: { ...process.env, KOM_NATIVE_FIXTURE_ADDON: 'foundation.node', KOM_IPC_CONTROL: '1' },
  });
  assert.ifError(result.error); assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes('PASS production-unsupported'));
});
test('idle live native resource keeps a child alive without JS timers', { timeout: 15000 }, async () => {
  const value = spawn(process.execPath, [child, 'live'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise(resolve => value.once('close', resolve));
  let output = '', errors = '';
  value.stdout.on('data', chunk => { output += chunk; }); value.stderr.on('data', chunk => { errors += chunk; });
  try {
    for (let i = 0; i < 200 && !output.includes('PASS idle-live-resource'); ++i) {
      assert.equal(value.exitCode, null, errors); await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(output.includes('PASS idle-live-resource'), errors);
    await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(value.exitCode, null);
  } finally {
    if (value.exitCode === null && value.signalCode === null) value.kill();
    await exited;
    const fixture = output.split(/\r?\n/).find(line => line.startsWith('FIXTURE '));
    if (fixture) rmSync(JSON.parse(fixture.slice(8)).directory, { recursive: true, force: true });
  }
  // This is a keep-alive witness only. Forced termination is not a normal-exit pass.
});
test('forced worker-environment cleanup reaps live native resources', { timeout: 15000 }, async () => {
  const worker = new Worker(new URL('./ipc-native-child.mjs', import.meta.url), { argv: ['worker-live'] });
  let directory;
  try {
    const ready = await new Promise((resolve, reject) => {
      worker.once('message', resolve); worker.once('error', reject);
      worker.once('exit', code => reject(new Error(`Worker exited before ready: ${code}`)));
    });
    assert.equal(ready.ready, true); directory = ready.directory;
    const second = new Worker(new URL('./ipc-native-child.mjs', import.meta.url), { argv: ['env-refused'] });
    const refused = await new Promise((resolve, reject) => { second.once('message', resolve); second.once('error', reject); });
    assert.equal(refused.refused, true);
    assert.equal(await new Promise(resolve => second.once('exit', resolve)), 0);
    assert.equal(await worker.terminate(), 1);
  } finally {
    await worker.terminate();
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
});

for (let stage = 1; stage <= 4; ++stage) test(`native initialization failure stage ${stage} cleans up and exits`, {
  skip: process.env.KOM_NATIVE_FIXTURE_ADDON === 'foundation.node', timeout: 15000,
}, () => {
  const result = spawnSync(process.execPath, [child, `init-failure-${stage}`], { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error); assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes('PASS initialization-failure-cleanup'));
});

test('production IPC addon has no test controls', async () => {
  const { createRequire } = await import('node:module');
  const binding = createRequire(import.meta.url)('../dist/foundation.node').ipc;
  assert.deepEqual(Object.getOwnPropertyNames(binding).sort(), ['connect', 'listen']);
});
