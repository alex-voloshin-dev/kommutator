import assert from 'node:assert/strict';
import { basename, dirname } from 'node:path';
import test from 'node:test';
import { compilerEnvironment, ordinaryDriver, sdkSnapshot } from './sdk-snapshot.mjs';
import { execute } from './control.mjs';
const good = { status: 0, signal: null, error: null, stdout: '/sdk', stderr: '' };
const setup = () => ({ selectedDriver: '/tool/clang++', defaultDriver: '/usr/bin/c++', probe: '/evidence/probe.cc',
  isolatedCwd: '/evidence', foundationCwd: '/repo/native', env: { SDKROOT: '/existing' }, record() {}, now: () => 0 });
test('snapshot compares identical source/flags/environment and only declared cwd/wrapper differences', () => {
  const options = setup(); const calls = [];
  const results = sdkSnapshot({ ...options, invoke(command, args, settings) {
    calls.push({ command, args, settings });
    assert.equal(settings.env, options.env); assert.equal(settings.timeout, 10000); assert.equal(settings.maxBytes, 65536);
    return { ...good, status: args.includes('-fsyntax-only') ? 1 : 0 };
  } });
  assert.equal(calls.length, 10); assert.equal(results.length, 10);
  const flags = ['-std=c++17', '-v', '-fsyntax-only', options.probe];
  for (const i of [5, 6, 8, 9]) assert.deepEqual(calls[i].args, flags);
  assert.deepEqual(calls[7].args, ['--sdk', 'macosx', 'clang++', ...flags]);
  assert.equal(calls[5].settings.cwd, options.isolatedCwd);
  assert.equal(calls[8].settings.cwd, options.foundationCwd);
  assert.deepEqual(options.env, { SDKROOT: '/existing' });
});
test('incomplete comparison or discovery failure is retained then aborts, never skipped', () => {
  for (const bad of [{ ...good, error: 'ETIMEDOUT' }, { ...good, error: 'ENOBUFS' },
    { ...good, error: 'ENOENT' }, { ...good, signal: 'SIGKILL', status: null }, { ...good, status: undefined }]) {
    let count = 0; const records = [];
    assert.throws(() => sdkSnapshot({ ...setup(), record: entry => records.push(entry),
      invoke: () => ++count === 6 ? bad : good }));
    assert.equal(count, 6); assert.equal(records.at(-1).result, bad);
  }
  assert.throws(() => sdkSnapshot({ ...setup(), invoke: () => ({ ...good, status: 1 }) }));
  assert.throws(() => sdkSnapshot({ ...setup(), invoke: () => ({ ...good, stdout: '' }) }), /discovery evidence/);
});
test('aggregate monotonic deadline rejects a late successful command after retaining evidence', () => {
  let clock = 0; let recorded = 0;
  assert.throws(() => sdkSnapshot({ ...setup(), now: () => clock,
    invoke: () => { clock = 150001; return good; }, record: () => ++recorded }), /deadline exceeded/);
  assert.equal(recorded, 1);
});
test('environment evidence is allowlisted and hashed; ordinary driver retains invocation path', () => {
  const env = { CXX: process.execPath, SDKROOT: '/private/path', SECRET: 'never-record' };
  const evidence = compilerEnvironment(env);
  assert.equal(JSON.stringify(evidence).includes('/private/path'), false);
  assert.equal(JSON.stringify(evidence).includes('never-record'), false);
  assert.equal(evidence.SDKROOT.present, true); assert.equal(evidence.DEVELOPER_DIR.present, false);
  assert.equal(ordinaryDriver(env).path, process.execPath);
  assert.equal(ordinaryDriver({ CXX: basename(process.execPath), PATH: dirname(process.execPath) }).path, process.execPath);
  assert.throws(() => compilerEnvironment({ SDKROOT: 'x'.repeat(4097) }));
  assert.throws(() => ordinaryDriver({ CXX: 'bad\ncommand' }));
});
test('real SDK-sized capture fails closed at 64 KiB', () => {
  const result = execute(process.execPath, ['-e', 'process.stdout.write("x".repeat(131072))'], { maxBytes: 65536 });
  assert.equal(result.error, 'ENOBUFS'); assert.ok(result.stdout.length <= 65536);
});
