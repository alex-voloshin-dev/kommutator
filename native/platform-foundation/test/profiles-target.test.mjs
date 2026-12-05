import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const native = createRequire(import.meta.url)('../dist/foundation.node').profiles;

test('a real second-principal directory refuses native profile access', () => {
  // Provision this outside the test as a different ordinary OS account. The fixture never
  // changes owners, grants access, impersonates a peer, or repairs its supplied directory.
  const directory = process.env.KOM_PROFILE_OTHER_PRINCIPAL_DIRECTORY;
  assert.ok(directory, 'Required second-account directory fixture is unavailable; qualification remains open');
  assert.throws(() => {
    const unexpected = native.openDirectory(directory); unexpected.close();
  }, error => ['unsafe-profile', 'io-unavailable'].includes(error.code));
});

test('a real nonlocal or cross-environment mount refuses profile admission', () => {
  const directory = process.env.KOM_PROFILE_NONLOCAL_DIRECTORY;
  assert.ok(directory, 'Required accessible nonlocal/shared mount fixture is unavailable; qualification remains open');
  assert.throws(() => {
    const unexpected = native.openDirectory(directory); unexpected.close();
  }, error => ['unsupported-filesystem', 'unsafe-profile', 'invalid-argument'].includes(error.code));
});
