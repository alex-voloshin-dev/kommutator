import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { compilerIdentity, requireCompilerObservation } from './compiler.mjs';

test('C++ driver alias remains executable while hashes identify its resolved binary', () => {
  const driver = resolve('test-toolchain/clang++');
  const binary = resolve('test-toolchain/clang');
  let hashed;
  const identity = compilerIdentity(driver, path => {
    assert.equal(path, driver); return binary;
  }, path => { hashed = path; return 'a'.repeat(64); });
  // Using resolvedPath as command would select a different driver mode.
  assert.equal(identity.path, driver);
  assert.notEqual(identity.path, identity.resolvedPath);
  assert.equal(hashed, binary);
  assert.equal(identity.sha256, 'a'.repeat(64));
});
test('compiler discovery refuses relative, empty and multiline command output', () => {
  for (const input of ['', 'clang++', `${resolve('clang++')}\nsecond`, `${resolve('clang++')}\0`]) {
    let resolverCalls = 0;
    assert.throws(() => compilerIdentity(input, () => { ++resolverCalls; return resolve('clang'); }, () => 'unused'),
      { message: 'Expected one absolute compiler driver path' });
    assert.equal(resolverCalls, 0);
  }
});

test('compiler comparison permits completed exits but refuses incomplete diagnostics', () => {
  const completed = { status: 0, signal: null, error: null };
  requireCompilerObservation(completed);
  requireCompilerObservation({ ...completed, status: 1 });
  for (const change of [
    { error: 'ETIMEDOUT' }, { error: 'DEADLINE' }, { error: 'ENOBUFS' }, { error: 'ENOENT' },
    { signal: 'SIGABRT' }, { signal: 'SIGKILL' }, { status: null }, { status: undefined },
    { status: -1 }, { status: 0.5 }, { status: 256 },
  ]) assert.throws(() => requireCompilerObservation({ ...completed, ...change }),
    { message: 'Compiler comparison did not complete normally' });
});
