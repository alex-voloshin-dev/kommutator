import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { platformServices } from '../dist/profiles.js';
import { nativeProfileFor } from '../dist/profile-access.js';
import { createRuntimeRead } from '../dist/runtime-core.js';

const native = createRequire(import.meta.url)('../dist/foundation.node').runtimeRead;
const deadline = () => process.hrtime.bigint() + 100_000_000n;

function profile(t) {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'kom-read-selection-'));
  if (process.platform === 'win32') {
    const script = [
      "$ErrorActionPreference='Stop'",
      '$acl=New-Object Security.AccessControl.DirectorySecurity',
      '$acl.SetAccessRuleProtection($true,$false)',
      '$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User',
      '$acl.SetOwner($sid)',
      "foreach($p in @($sid,[Security.Principal.SecurityIdentifier]'S-1-5-18')) { $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($p,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))) }",
      '([IO.DirectoryInfo]$env:KOM_TEST_PROFILE).SetAccessControl($acl)',
    ].join(';');
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, KOM_TEST_PROFILE: directory }, timeout: 10_000, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
  } else chmodSync(directory, 0o700);
  const opened = platformServices.profile.openVerified({ directory, mode: 'fresh' });
  assert.ok('profile' in opened, opened.kind);
  t.after(() => { opened.profile.close(); rmSync(directory, { recursive: true, force: true }); });
  return opened.profile;
}

test('dedicated native worker returns a missing selection without exposing a record path', async t => {
  const verified = profile(t);
  const admission = native.readSelection(nativeProfileFor(verified), deadline());
  assert.equal(typeof admission.promise?.then, 'function');
  assert.deepEqual(await admission.promise, { kind: 'missing' });
  const facade = createRuntimeRead(native);
  assert.deepEqual(await facade.readSelection(verified), { kind: 'missing' });
});

test('native selection read rejects malformed deadline and receiver', async t => {
  const verified = profile(t);
  const raw = nativeProfileFor(verified);
  assert.throws(() => native.readSelection(raw, 0), { code: 'invalid-argument' });
  assert.throws(() => native.readSelection(raw, 0n), { code: 'deadline-expired' });
  assert.throws(() => native.readSelection.call({}, raw, deadline()), { code: 'invalid-receiver' });
  assert.throws(() => native.readSelection(raw, deadline(), 'extra'), { code: 'invalid-argument' });
  assert.throws(() => native.readSelection({}, deadline()), { code: 'invalid-argument' });
  // A failed retained-authority capture must release its provisional worker
  // and byte/handle credits before a valid request is admitted.
  const admission = native.readSelection(raw, deadline());
  assert.deepEqual(await admission.promise, { kind: 'missing' });
});

test('worker runtime exits cleanly after an ordinary read', t => {
  const verified = profile(t);
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('./runtime-read-child.mjs', import.meta.url)),
    verified.scope.canonicalDirectory], { timeout: 5_000, encoding: 'utf8', shell: false });
  assert.equal(child.error, undefined);
  assert.equal(child.status, 0, child.stderr);
});

test('native worker parses a selected record and preserves writer contention as busy', async t => {
  const verified = profile(t);
  const selected = {
    format: 'selected-runtime-v1', profileId: verified.descriptor.profile_id,
    digest: 'a'.repeat(64), runtimeContract: 4, daemonSchema: 6,
    activationEpoch: randomUUID(),
  };
  const written = platformServices.files.replaceCAS(verified, { namespace: 'runtime', key: 'selected' },
    null, Buffer.from(JSON.stringify(selected)));
  assert.equal(written.kind, 'published');
  const held = platformServices.lease.tryAcquire(verified, 'writer');
  assert.equal(held.kind, 'held');
  try {
    const blocked = native.readSelection(nativeProfileFor(verified), deadline());
    assert.deepEqual(await blocked.promise, { kind: 'busy' });
  } finally { held.lease.close(); }
  const admission = native.readSelection(nativeProfileFor(verified), deadline());
  assert.deepEqual(await admission.promise, { kind: 'present', revision: written.revision, value: selected });
});

test('native admission enforces one read per profile and two process slots without a queue', async t => {
  const firstProfile = profile(t);
  const secondProfile = profile(t);
  const thirdProfile = profile(t);
  const first = native.readSelection(nativeProfileFor(firstProfile), deadline());
  assert.equal(native.readSelection(nativeProfileFor(firstProfile), deadline()).kind, 'busy');
  const second = native.readSelection(nativeProfileFor(secondProfile), deadline());
  assert.equal(native.readSelection(nativeProfileFor(thirdProfile), deadline()).kind, 'busy');
  assert.deepEqual(await first.promise, { kind: 'missing' });
  assert.deepEqual(await second.promise, { kind: 'missing' });
});

test('facade rejects after deadline even if native completion is delivered late', async t => {
  const verified = profile(t);
  let complete;
  let cancelled = 0;
  const read = createRuntimeRead({ readSelection: () => ({
    promise: new Promise(resolve => { complete = resolve; }), cancel: () => { cancelled++; },
  }) });
  const pending = read.readSelection(verified, { timeoutMs: 100 });
  await assert.rejects(pending, { code: 'deadline-expired' });
  complete({ kind: 'missing' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, 1);
});

test('facade cancellation retains native responsibility and rejects malformed options', async t => {
  const verified = profile(t);
  const controller = new AbortController();
  let cancel = 0;
  const read = createRuntimeRead({ readSelection: () => ({
    promise: new Promise(() => {}), cancel: () => { cancel++; },
  }) });
  const pending = read.readSelection(verified, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { code: 'cancelled' });
  assert.equal(cancel, 1);
  await assert.rejects(read.readSelection(verified, { timeoutMs: 101 }), { code: 'invalid-argument' });
  await assert.rejects(read.readSelection(verified, { get timeoutMs() { return 100; } }), { code: 'invalid-argument' });
  let trapped = false;
  await assert.rejects(read.readSelection(verified, new Proxy({}, {
    ownKeys() { trapped = true; throw new Error('option trap must not execute'); },
  })), { code: 'invalid-argument' });
  assert.equal(trapped, false);
});
