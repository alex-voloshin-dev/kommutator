import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { platformServices as services } from '../dist/profiles.js';
import { createPlatformServices } from '../dist/profiles-core.js';
import { acquireLease } from '../index.mjs';
import { FreshNativeHostId } from '../../../packages/protocol/dist/experimental-native.js';

const require = createRequire(import.meta.url);
const native = require('../dist/foundation.node').profiles;
const testing = require('../dist/foundation-test.node').profiles;
const testServices = createPlatformServices(testing);
const key = { namespace: 'recovery', key: 'state' };
const leaf = 'record-8-recovery-state.bin';
const descriptorLeaf = 'native-profile-v1.bin';
const payload = value => new Uint8Array([value]);
const code = (fn, expected) => assert.throws(fn, error => error.code === expected);
const fixtures = new WeakMap();
function fixture(t) {
  let state = fixtures.get(t);
  if (!state) {
    state = { close: [], directories: [] }; fixtures.set(t, state);
    t.after(async () => {
      const errors = [];
      // Windows deliberately denies deleting retained profile ancestors. Close every
      // fixture process/handle before removing directories, independent of hook ordering.
      for (const close of [...state.close].reverse()) {
        try { await close(); } catch (error) { errors.push(error); }
      }
      for (const directory of [...state.directories].reverse()) {
        try { rmSync(directory, { recursive: true, force: true }); } catch (error) { errors.push(error); }
      }
      if (errors.length) throw new AggregateError(errors, 'profile fixture cleanup failed');
    });
  }
  return state;
}
function cleanup(t, close) { fixture(t).close.push(close); }

function windowsAcl(paths, publicRead = false, file = false) {
  const script = [
    "$ErrorActionPreference='Stop'",
    'foreach($path in $env:KOM_PROFILE_FIXTURES.Split([char]10)) {',
    `$acl=New-Object Security.AccessControl.${file ? 'FileSecurity' : 'DirectorySecurity'}`,
    '$acl.SetAccessRuleProtection($true,$false)',
    '$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User',
    '$acl.SetOwner($sid)',
    `foreach($p in @($sid,[Security.Principal.SecurityIdentifier]'S-1-5-18')) { $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($p,'FullControl','${file ? 'None' : 'ContainerInherit,ObjectInherit'}','None','Allow'))) }`,
    publicRead ? "$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]'S-1-1-0','ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))" : '',
    `([IO.${file ? 'FileInfo' : 'DirectoryInfo'}]$path).SetAccessControl($acl)`, '}',
  ].filter(Boolean).join(';');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, KOM_PROFILE_FIXTURES: paths.join('\n') }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr);
}
function directory(t, base = realpathSync(tmpdir())) {
  const path = mkdtempSync(join(base, 'kom-profile-'));
  fixture(t).directories.push(path);
  if (process.platform === 'win32') windowsAcl([path]); else chmodSync(path, 0o700);
  return path;
}
function opened(t, path = directory(t), implementation = services) {
  const out = implementation.profile.openVerified({ directory: path, mode: 'fresh' });
  assert.ok('profile' in out, out.kind);
  cleanup(t, () => out.profile.close());
  return { path, profile: out.profile, out };
}
function envelope(value, revision = randomBytes(16)) {
  const body = Buffer.from(JSON.stringify(value)); const header = Buffer.alloc(28);
  header.write('KOMREC01'); revision.copy(header, 8); header.writeUInt32BE(body.length, 24);
  return Buffer.concat([header, body]);
}
function rawDescriptor(handle, host = 'laptop-' + 'a'.repeat(32)) {
  const scope = handle.inspect();
  return { format: 'native-profile-v1', profile_id: randomUUID(), platform: scope.platform,
    environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity, host };
}
function child(t, ...args) {
  const value = spawn(process.execPath, [fileURLToPath(new URL('./profiles-child.mjs', import.meta.url)), ...args], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = ''; value.stderr.on('data', bytes => { stderr = (stderr + bytes).slice(-8192); });
  const exited = once(value, 'exit');
  const lines = createInterface({ input: value.stdout }); const iterator = lines[Symbol.asyncIterator]();
  cleanup(t, async () => {
    if (value.exitCode === null && value.signalCode === null) value.kill('SIGKILL');
    await exited; lines.close();
  });
  return { value, exited, diagnostics() {
    return stderr.split(/\r?\n/).filter(line =>
      /^n03-acquire phase=[1-5] errno-at-reject=[0-9]+$/.test(line) ||
      /^n03-read-descriptor phase=acquire$/.test(line)).slice(0, 8);
  }, async line() {
    const line = await iterator.next(); assert.equal(line.done, false, stderr); return line.value;
  }, async result() { return JSON.parse(await this.line()); } };
}

test('profile is stable, opaque and independently bound to native identity', t => {
  const { path, profile, out } = opened(t);
  assert.equal(out.kind, 'initialized');
  assert.equal(profile.descriptor.directory_identity, profile.scope.directoryIdentity);
  FreshNativeHostId.parse(profile.descriptor.host);
  const again = services.profile.openVerified({ directory: path, mode: 'fresh', hostPrefix: 'different' });
  assert.equal(again.kind, 'opened');
  assert.deepEqual(again.profile.descriptor, profile.descriptor); again.profile.close();
  code(() => services.files.readPrivate({ ...profile }, key), 'invalid-receiver');
  code(() => new profile.constructor(Symbol('forged'), {}, profile.descriptor, profile.scope), 'invalid-receiver');
  profile.close(); profile.close(); code(() => services.files.readPrivate(profile, key), 'profile-closed');
  const raw = native.openDirectory(path);
  code(() => raw.inspect.call({}), 'invalid-receiver'); raw.close();
  code(() => raw.inspect(), 'profile-closed');
  for (const name of ['configureTest', 'configureTestDirectory', 'inspectTestAcl', 'testAclUnknown', 'inspectDefaultAcl', 'testAclFixture', 'readTestAcl']) {
    assert.equal(name in native, false);
  }
});

test('fresh prefix grammar handles leading punctuation, underscores and empty values', t => {
  for (const prefix of ['!Laptop', '_laptop', '', '!!!', '_'.repeat(80), 'LONG'.repeat(20)]) {
    const out = services.profile.openVerified({ directory: directory(t), mode: 'fresh', hostPrefix: prefix });
    assert.equal(out.kind, 'initialized'); FreshNativeHostId.parse(out.profile.descriptor.host);
    if (prefix === '!Laptop' || prefix === '_laptop') assert.match(out.profile.descriptor.host, /^laptop-/);
    out.profile.close();
  }
});

test('native descriptor parser rejects malformed or forged authority without JS validation', t => {
  const path = directory(t), raw = native.openDirectory(path); cleanup(t, () => raw.close());
  const good = rawDescriptor(raw);
  for (const value of [
    { ...good, principal: 'other-user' }, { ...good, directory_identity: 'wrong' },
    { ...good, profile_id: 'not-uuid' }, { ...good, platform: 'wrong' },
    { ...good, environment: 'wrong' }, { ...good, host: 'legacy-host' }, { ...good, extra: 'x' },
  ]) code(() => raw.initializeDescriptor(Buffer.from(JSON.stringify(value))), 'invalid-record');
  for (const value of ['null', '{}', '[]', JSON.stringify(good).replace('"format":', '"format":"duplicate","format":')]) {
    code(() => raw.initializeDescriptor(Buffer.from(value)), 'invalid-record');
  }
  assert.equal(existsSync(join(path, descriptorLeaf)), false);
  const escaped = JSON.stringify(good).replace('native-profile-v1', '\\u006eative-profile-v1');
  assert.equal(raw.initializeDescriptor(Buffer.from(escaped)).kind, 'published');
});

test('missing, corrupt, legacy and copied state never silently reseed', t => {
  const path = directory(t);
  code(() => services.profile.openVerified({ directory: path, mode: 'existing' }), 'invalid-record');
  writeFileSync(join(path, 'config.json'), 'legacy-data', { mode: 0o600 });
  code(() => services.profile.openVerified({ directory: path, mode: 'fresh' }), 'unsafe-profile');
  assert.equal(readFileSync(join(path, 'config.json'), 'utf8'), 'legacy-data');
  const first = opened(t); first.profile.close();
  const stored = JSON.parse(readFileSync(join(first.path, descriptorLeaf)).subarray(28));
  stored.host = 'existing-posix-host';
  writeFileSync(join(first.path, descriptorLeaf), envelope(stored));
  const migrated = services.profile.openVerified({ directory: first.path, mode: 'existing' });
  assert.equal(migrated.kind, 'opened'); assert.equal(migrated.profile.descriptor.host, stored.host); migrated.profile.close();
  const second = directory(t); writeFileSync(join(second, descriptorLeaf), envelope(stored), { mode: 0o600 });
  if (process.platform === 'win32') windowsAcl([join(second, descriptorLeaf)], false, true);
  code(() => services.profile.openVerified({ directory: second, mode: 'existing' }), 'invalid-record');
  writeFileSync(join(first.path, descriptorLeaf), 'broken');
  code(() => services.profile.openVerified({ directory: first.path, mode: 'fresh' }), 'invalid-record');
});

test('CAS bounds payloads, detects A-B-A, preserves unrelated state and denies path escapes', t => {
  const { path, profile } = opened(t);
  const other = { namespace: 'runtime', key: 'selected' };
  assert.deepEqual(services.files.readPrivate(profile, key), { kind: 'missing' });
  const a = services.files.replaceCAS(profile, key, null, payload(1)); assert.equal(a.kind, 'published');
  assert.equal(services.files.replaceCAS(profile, key, null, payload(9)).kind, 'conflict');
  const b = services.files.replaceCAS(profile, key, a.revision, payload(2)); assert.equal(b.kind, 'published');
  const a2 = services.files.replaceCAS(profile, key, b.revision, payload(1)); assert.equal(a2.kind, 'published');
  assert.notEqual(a2.revision, a.revision);
  assert.equal(services.files.replaceCAS(profile, key, a.revision, payload(3)).kind, 'conflict');
  const before = readFileSync(join(path, leaf));
  assert.equal(services.files.replaceCAS(profile, other, null, new Uint8Array(1_048_576)).kind, 'published');
  assert.deepEqual(readFileSync(join(path, leaf)), before);
  code(() => services.files.replaceCAS(profile, other, null, new Uint8Array(1_048_577)), 'invalid-argument');
  assert.equal(services.files.replaceCAS(profile, { namespace: 'empty', key: 'a' }, null, new Uint8Array()).kind, 'published');
  for (const bad of [{ namespace: '../x', key: 'a' }, { namespace: 'profile', key: 'a' },
    { namespace: 'runtime', key: '..' }, { namespace: 'runtime', key: 'a:b' }]) {
    code(() => services.files.replaceCAS(profile, bad, null, payload(1)), 'invalid-argument');
  }
});

test('native generic mutation needs a bound descriptor and detects descriptor replacement', t => {
  const path = directory(t), raw = native.openDirectory(path); cleanup(t, () => raw.close());
  code(() => raw.replaceRecord('recovery', 'state', null, payload(1)), 'invalid-record');
  assert.equal(existsSync(join(path, leaf)), false);
  const { profile } = opened(t, path);
  const changed = { ...profile.descriptor, profile_id: randomUUID() };
  writeFileSync(join(path, descriptorLeaf), envelope(changed));
  code(() => services.files.readPrivate(profile, key), 'invalid-record');
});

test('N02 and N03 daemon locks exclude each other in both directions and across processes', { timeout: 15000 }, async t => {
  const { path, profile } = opened(t);
  const old = acquireLease(path);
  assert.deepEqual(services.lease.tryAcquire(profile, 'daemon'), { kind: 'busy' });
  const oldChild = child(t, 'n03-lease', path); assert.equal((await oldChild.result()).kind, 'busy');
  old.close();
  const current = services.lease.tryAcquire(profile, 'daemon'); assert.equal(current.kind, 'held');
  code(() => acquireLease(path), 'lease-busy');
  const newChild = child(t, 'n02-lease', path); assert.equal((await newChild.result()).code, 'lease-busy');
  current.lease.close();
  const oldHolder = child(t, 'n02-lease', path); assert.equal((await oldHolder.result()).kind, 'held');
  assert.equal(services.lease.tryAcquire(profile, 'daemon').kind, 'busy');
  oldHolder.value.kill('SIGKILL'); await oldHolder.exited;
  const newHolder = child(t, 'n03-lease', path); assert.equal((await newHolder.result()).kind, 'held');
  code(() => acquireLease(path), 'lease-busy');
  newHolder.value.kill('SIGKILL'); await newHolder.exited;
  const successor = acquireLease(path); successor.close();
});

test('held writer blocks reads and writes, survives profile close, and is never unlinked', t => {
  const { path, profile } = opened(t);
  const lease = services.lease.tryAcquire(profile, 'writer'); assert.equal(lease.kind, 'held');
  const identity = statSync(join(path, 'writer.lock')).ino;
  assert.deepEqual(services.files.readPrivate(profile, key), { kind: 'busy' });
  assert.deepEqual(services.files.replaceCAS(profile, key, null, payload(1)), { kind: 'busy' });
  profile.close();
  const raw = native.openDirectory(path); assert.equal(raw.tryAcquire('writer').kind, 'busy');
  lease.lease.close(); lease.lease.close();
  const successor = raw.tryAcquire('writer'); assert.equal(successor.kind, 'held'); successor.lease.close(); raw.close();
  assert.equal(statSync(join(path, 'writer.lock')).ino, identity);
});

test('concurrent fresh callers reuse exactly one descriptor and host', { timeout: 15000 }, async t => {
  const path = directory(t);
  const contenders = Array.from({ length: 6 }, () => child(t, 'initialize', path));
  const closed = Promise.all(contenders.map(({ value }) => once(value, 'close')));
  const results = await Promise.all(contenders.map(value => value.result()));
  await closed;
  const evidence = JSON.stringify({ outcomes: results.map(value => value.kind),
    acquire: contenders.map(value => value.diagnostics()) });
  assert.equal(results.filter(value => value.kind === 'initialized').length, 1, evidence);
  for (const value of results) assert.deepEqual(value.descriptor, results[0].descriptor, evidence);
});

test('write/flush failures preserve old state and post-publication failure is explicitly uncertain', t => {
  const { path, profile } = opened(t, directory(t), testServices);
  const first = testServices.files.replaceCAS(profile, key, null, payload(1));
  for (const point of ['prewrite', 'preflush', 'prepublish']) {
    testing.configureTest(point, 'fail');
    code(() => testServices.files.replaceCAS(profile, key, first.revision, payload(2)), 'io-unavailable');
    assert.equal(testServices.files.readPrivate(profile, key).revision, first.revision);
    assert.equal(readdirSync(path).some(name => name.startsWith('.native-temp-')), false);
  }
  testing.configureTest('postpublish', 'fail');
  const uncertain = testServices.files.replaceCAS(profile, key, first.revision, payload(2));
  assert.equal(uncertain.kind, 'uncertain');
  assert.equal(testServices.files.readPrivate(profile, key).revision, uncertain.attemptedRevision);
  assert.equal(statSync(join(path, leaf)).nlink, 1);
});

test('initialization uncertainty releases both locks and explicit inspection never promotes durability', t => {
  const path = directory(t); testing.configureTest('postpublish', 'fail');
  const uncertain = testServices.profile.openVerified({ directory: path, mode: 'fresh' });
  assert.equal(uncertain.kind, 'uncertain'); assert.equal('profile' in uncertain, false);
  const observed = testServices.profile.inspectInitialization(path, uncertain.attemptedRevision);
  assert.equal(observed.kind, 'observed-same'); assert.equal(observed.durability, 'unknown');
  assert.equal('profile' in observed, false);
  const raw = native.openDirectory(path);
  for (const purpose of ['bootstrap', 'writer']) {
    const lease = raw.tryAcquire(purpose); assert.equal(lease.kind, 'held'); lease.lease.close();
  }
  raw.close();
  const next = services.profile.openVerified({ directory: path, mode: 'existing' });
  assert.equal(next.kind, 'opened'); next.profile.close();
});

test('publication replies bypass prototype setters and are completely allocated before mutation', t => {
  const path = directory(t), raw = testing.openDirectory(path); cleanup(t, () => raw.close());
  const descriptor = Buffer.from(JSON.stringify(rawDescriptor(raw)));
  for (const point of ['result-prepare', 'result-property']) {
    testing.configureTest(point, 'fail');
    code(() => raw.initializeDescriptor(descriptor), 'io-unavailable');
    assert.equal(raw.readDescriptor().kind, 'missing');
  }
  let calls = 0, initialized, replaced;
  const names = ['kind', 'revision', 'attemptedRevision'];
  const saved = names.map(name => Object.getOwnPropertyDescriptor(Object.prototype, name));
  try {
    for (const name of names) Object.defineProperty(Object.prototype, name, {
      configurable: true, set() { ++calls; throw new Error('prototype setter must not execute'); },
    });
    initialized = raw.initializeDescriptor(descriptor);
    replaced = raw.replaceRecord(key.namespace, key.key, null, payload(1));
  } finally {
    for (let i = 0; i < names.length; ++i) {
      if (saved[i]) Object.defineProperty(Object.prototype, names[i], saved[i]);
      else delete Object.prototype[names[i]];
    }
  }
  assert.equal(calls, 0); assert.equal(initialized.kind, 'published'); assert.equal(replaced.kind, 'published');
  assert.equal(Object.hasOwn(replaced, 'revision'), true);
  for (const point of ['result-prepare', 'result-property']) {
    testing.configureTest(point, 'fail');
    code(() => raw.replaceRecord(key.namespace, key.key, replaced.revision, payload(2)), 'io-unavailable');
    assert.equal(raw.readRecord(key.namespace, key.key).revision, replaced.revision);
  }
});

test('checked close failures preserve prepublication state or return the preallocated uncertain revision', t => {
  const path = directory(t), raw = testing.openDirectory(path); cleanup(t, () => raw.close());
  const candidate = Buffer.from(JSON.stringify(rawDescriptor(raw)));
  testing.configureTest('temp-close', 'fail');
  code(() => raw.initializeDescriptor(candidate), 'io-unavailable');
  assert.equal(raw.readDescriptor().kind, 'missing');
  testing.configureTest('lease-close', 'fail');
  const initialized = raw.initializeDescriptor(candidate);
  assert.equal(initialized.kind, 'uncertain'); assert.equal(raw.readDescriptor().revision, initialized.attemptedRevision);
  const retained = readFileSync(join(path, descriptorLeaf));
  assert.equal(raw.initializeDescriptor(Buffer.from(JSON.stringify(rawDescriptor(raw)))).kind, 'conflict');
  testing.configureTest('lease-close', 'fail');
  code(() => raw.initializeDescriptor(candidate), 'io-unavailable');
  assert.deepEqual(readFileSync(join(path, descriptorLeaf)), retained);
  for (const purpose of ['bootstrap', 'writer']) {
    const held = raw.tryAcquire(purpose); assert.equal(held.kind, 'held'); held.lease.close();
  }
  let current = raw.replaceRecord(key.namespace, key.key, null, payload(1)).revision;
  testing.configureTest('temp-close', 'fail');
  code(() => raw.replaceRecord(key.namespace, key.key, current, payload(2)), 'io-unavailable');
  assert.equal(raw.readRecord(key.namespace, key.key).revision, current);
  const points = ['postrecord-close', 'lease-close', ...(process.platform === 'win32' ? ['target-close'] : [])];
  for (const point of points) {
    testing.configureTest(point, 'fail');
    const uncertain = raw.replaceRecord(key.namespace, key.key, current, payload(2));
    assert.equal(uncertain.kind, 'uncertain');
    const observed = raw.readRecord(key.namespace, key.key);
    assert.equal(observed.revision, uncertain.attemptedRevision); current = observed.revision;
    const lease = raw.tryAcquire('writer'); assert.equal(lease.kind, 'held'); lease.lease.close();
  }
});

test('facade cleanup failure cannot replace an already uncertain initialization outcome', t => {
  const path = directory(t);
  const wrapped = createPlatformServices({ openDirectory(input) {
    const raw = testing.openDirectory(input);
    return {
      inspect: () => raw.inspect(), readDescriptor: () => raw.readDescriptor(),
      initializeDescriptor: value => { testing.configureTest('postpublish', 'fail'); return raw.initializeDescriptor(value); },
      close: () => { raw.close(); throw Object.assign(new Error('io-unavailable'), { code: 'io-unavailable' }); },
    };
  } });
  const outcome = wrapped.profile.openVerified({ directory: path, mode: 'fresh' });
  assert.equal(outcome.kind, 'uncertain');
  const observed = services.profile.inspectInitialization(path, outcome.attemptedRevision);
  assert.equal(observed.kind, 'observed-same'); assert.equal(observed.durability, 'unknown');
});

test('reader-open and postpublish barriers exclude concurrent operations without relaxing link checks', { timeout: 15000 }, async t => {
  const { path, profile } = opened(t);
  const first = services.files.replaceCAS(profile, key, null, payload(1));
  const reader = child(t, 'read', path, 'reader-open'); assert.equal(await reader.line(), 'pause:reader-open');
  assert.equal(services.files.replaceCAS(profile, key, first.revision, payload(2)).kind, 'busy');
  reader.value.stdin.write('x'); assert.deepEqual((await reader.result()).bytes, [1]); await reader.exited;
  const writer = child(t, 'write', path, 'postpublish', first.revision);
  assert.equal(await writer.line(), 'pause:postpublish');
  assert.equal(services.files.readPrivate(profile, key).kind, 'busy');
  assert.equal(statSync(join(path, leaf)).nlink, 1);
  writer.value.kill('SIGKILL'); await writer.exited;
  const observed = services.files.readPrivate(profile, key);
  assert.equal(observed.kind, 'present'); assert.deepEqual([...observed.bytes], [2]);
});

test('fresh emptiness checks share writer ownership and interrupted temps are retained', { timeout: 15000 }, async t => {
  const path = directory(t);
  const initializer = child(t, 'initialize-pause', path, 'preempty');
  assert.equal(await initializer.line(), 'pause:preempty');
  const contender = child(t, 'raw-write', path); assert.equal((await contender.result()).kind, 'busy');
  initializer.value.stdin.write('x'); assert.equal((await initializer.result()).kind, 'initialized'); await initializer.exited;
  const next = directory(t), interrupted = child(t, 'initialize-pause', next, 'prepublish');
  assert.equal(await interrupted.line(), 'pause:prepublish'); interrupted.value.kill('SIGKILL'); await interrupted.exited;
  assert.ok(readdirSync(next).some(name => name.startsWith('.native-temp-')));
  code(() => services.profile.openVerified({ directory: next, mode: 'fresh' }), 'unsafe-profile');
  assert.deepEqual(services.profile.inspectInitialization(next, 'a'.repeat(32)), { kind: 'missing', durability: 'unknown' });
});

test('links, insecure files and parent substitutions fail closed without changing unrelated bytes', t => {
  const { path, profile } = opened(t);
  services.files.replaceCAS(profile, key, null, payload(1));
  linkSync(join(path, leaf), join(path, 'other-link'));
  code(() => services.files.readPrivate(profile, key), 'unsafe-record');
  const before = readFileSync(join(path, leaf));
  code(() => services.files.replaceCAS(profile, key, null, payload(2)), 'unsafe-record');
  assert.deepEqual(readFileSync(join(path, leaf)), before); rmSync(join(path, 'other-link'));
  if (process.platform !== 'win32') {
    chmodSync(join(path, leaf), 0o644);
    code(() => services.files.readPrivate(profile, key), 'unsafe-record'); chmodSync(join(path, leaf), 0o600);
    const renamed = path + '-renamed'; renameSync(path, renamed);
    fixture(t).directories.push(renamed); mkdirSync(path, { mode: 0o700 });
    code(() => services.files.readPrivate(profile, key), 'unsafe-profile');
  } else assert.throws(() => renameSync(path, path + '-renamed'));
  const parent = directory(t), alias = join(parent, 'alias');
  symlinkSync(parent, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => native.openDirectory(alias));
});

test('unsafe final directory refuses before creating any lock or descriptor', t => {
  const path = directory(t);
  if (process.platform === 'win32') windowsAcl([path], true); else chmodSync(path, 0o755);
  code(() => services.profile.openVerified({ directory: path, mode: 'fresh' }), 'unsafe-profile');
  assert.deepEqual(readdirSync(path), []);
});

test('native profile count is bounded and explicit close restores capacity', t => {
  const path = directory(t), handles = [];
  try {
    for (let i = 0; i < 64; ++i) handles.push(native.openDirectory(path));
    code(() => native.openDirectory(path), 'resource-limit'); handles.pop().close();
    const successor = native.openDirectory(path); successor.close();
  } finally { handles.forEach(value => value.close()); }
});

test('N02 and N03 share the aggregate lease budget without mutating rejected lock leaves', t => {
  const root = directory(t), paths = Array.from({ length: 65 }, (_, i) => join(root, `p${i}`));
  for (const path of paths) mkdirSync(path, { mode: 0o700 });
  if (process.platform === 'win32') windowsAcl(paths);
  const raw = native.openDirectory(paths[64]); cleanup(t, () => raw.close());
  const held = [];
  try {
    for (const path of paths.slice(0, 64)) held.push(acquireLease(path));
    code(() => raw.tryAcquire('writer'), 'resource-limit');
    assert.equal(existsSync(join(paths[64], 'writer.lock')), false);
    held.pop().close();
    const writer = raw.tryAcquire('writer'); assert.equal(writer.kind, 'held');
    try { code(() => acquireLease(paths[64]), 'lease-limit'); } finally { writer.lease.close(); }
  } finally { held.forEach(lease => lease.close()); }
});

test('malformed envelopes and permissive ancestor changes never authorize overwrite', t => {
  const parent = directory(t), path = join(parent, 'profile'); mkdirSync(path, { mode: 0o700 });
  if (process.platform === 'win32') windowsAcl([path]);
  const { profile } = opened(t, path);
  const first = services.files.replaceCAS(profile, key, null, payload(1));
  const valid = readFileSync(join(path, leaf));
  for (const malformed of [valid.subarray(0, 27), Buffer.concat([valid, Buffer.from([0])]), Buffer.alloc(1_048_605)]) {
    writeFileSync(join(path, leaf), malformed);
    assert.throws(() => services.files.readPrivate(profile, key), error => ['invalid-record', 'record-too-large'].includes(error.code));
    assert.throws(() => services.files.replaceCAS(profile, key, first.revision, payload(2)));
    assert.deepEqual(readFileSync(join(path, leaf)), malformed);
  }
  writeFileSync(join(path, leaf), valid);
  if (process.platform !== 'win32') {
    chmodSync(parent, 0o777);
    code(() => services.files.readPrivate(profile, key), 'unsafe-profile'); chmodSync(parent, 0o700);
    const target = join(path, 'retained'); renameSync(join(path, leaf), target); symlinkSync(target, join(path, leaf));
    code(() => services.files.readPrivate(profile, key), 'io-unavailable');
    assert.deepEqual(readFileSync(target), valid);
  }
});

test('actual default home ancestor chain is exercised without adopting existing state', t => {
  // This intentionally fails on an unsupported real default chain. A prepared /tmp success
  // must not conceal deny-only macOS ACLs or permissive Windows default ancestors.
  const path = directory(t, realpathSync(homedir()));
  let out;
  try { out = services.profile.openVerified({ directory: path, mode: 'fresh' }); }
  catch (error) {
    if (process.platform !== 'win32') {
      for (let component = path;; component = dirname(component)) {
        const info = statSync(component);
        const tool = process.platform === 'darwin' ? 'ls' : 'getfacl';
        const arguments_ = process.platform === 'darwin' ? ['-lde', component] : ['-cp', '--', component];
        const acl = spawnSync(tool, arguments_, { encoding: 'utf8', timeout: 3000, maxBuffer: 8192 });
        t.diagnostic(JSON.stringify({ component, uid: info.uid, gid: info.gid, mode: (info.mode & 0o7777).toString(8),
          acl: acl.status === 0 ? acl.stdout : 'query-unavailable' }));
        if (dirname(component) === component) break;
      }
    }
    throw error;
  }
  assert.equal(out.kind, 'initialized'); out.profile.close();
});

if (process.platform === 'linux') {
  test('Linux control rejects tmpfs and Windows/DrvFs paths instead of sharing state', t => {
    if (existsSync('/dev/shm')) {
      const path = directory(t, '/dev/shm');
      code(() => native.openDirectory(path), 'unsupported-filesystem'); assert.deepEqual(readdirSync(path), []);
    }
    code(() => native.openDirectory('C:\\Users\\test'), 'invalid-argument');
    code(() => native.openDirectory('\\\\wsl.localhost\\Ubuntu\\home'), 'invalid-argument');
  });
}

if (process.platform === 'win32') {
  test('a Windows target held without sharing contains publication failure and preserves content', { timeout: 15000 }, async t => {
    const { path, profile } = opened(t);
    const first = services.files.replaceCAS(profile, key, null, payload(1));
    const before = readFileSync(join(path, leaf));
    const script = [
      "$ErrorActionPreference='Stop'",
      '$file=[IO.File]::Open($env:KOM_PROFILE_LOCKED_FILE,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)',
      'try { [Console]::WriteLine("locked"); [Console]::ReadLine() | Out-Null } finally { $file.Dispose() }',
    ].join(';');
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, KOM_PROFILE_LOCKED_FILE: join(path, leaf) }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const exited = once(holder, 'exit'); const lines = createInterface({ input: holder.stdout });
    cleanup(t, async () => {
      if (holder.exitCode === null && holder.signalCode === null) holder.kill('SIGKILL');
      await exited; lines.close();
    });
    const [line] = await once(lines, 'line'); assert.equal(line, 'locked');
    code(() => services.files.replaceCAS(profile, key, first.revision, payload(2)), 'io-unavailable');
    holder.stdin.end('release\n'); assert.equal((await exited)[0], 0);
    assert.deepEqual(readFileSync(join(path, leaf)), before);
  });
}

if (process.platform === 'darwin') {
  test('Darwin ACL probe accepts a real empty ACL and rejects explicit allow and deny entries', t => {
    const path = directory(t);
    const chmod = args => {
      const value = spawnSync('chmod', args, { encoding: 'utf8', timeout: 5000 });
      assert.equal(value.error, undefined); assert.equal(value.status, 0, value.stderr);
    };
    cleanup(t, () => chmod(['-N', path]));
    chmod(['-N', path]);
    assert.deepEqual(testing.inspectTestAcl(path), { kind: 'accepted' });
    for (const point of ['acl-stat-query', 'acl-property-query']) {
      testing.configureTest(point, 'fail');
      code(() => testing.inspectTestAcl(path), 'io-unavailable');
      assert.deepEqual(testing.inspectTestAcl(path), { kind: 'accepted' });
    }
    for (const ace of ['everyone allow read', 'everyone deny delete']) {
      chmod(['+a', ace, path]); code(() => testing.inspectTestAcl(path), 'unsafe-profile');
      chmod(['-N', path]); assert.equal(testing.inspectTestAcl(path).kind, 'accepted');
    }
    code(() => testing.inspectTestAcl(join(path, 'absent')), 'io-unavailable');
  });
  test('an unsupported macOS deny ACL on a retained ancestor triggers refusal', t => {
    const parent = directory(t), path = join(parent, 'profile'); mkdirSync(path, { mode: 0o700 });
    const { profile } = opened(t, path);
    const changed = spawnSync('chmod', ['+a', 'everyone deny read', parent], { encoding: 'utf8', timeout: 5000 });
    assert.equal(changed.error, undefined); assert.equal(changed.status, 0, changed.stderr);
    cleanup(t, () => {
      const removed = spawnSync('chmod', ['-N', parent], { encoding: 'utf8', timeout: 5000 });
      assert.equal(removed.status, 0, removed.stderr);
    });
    code(() => services.files.readPrivate(profile, key), 'unsafe-profile');
  });
}

if (process.platform === 'linux') {
  const undefinedId = 0xffffffff;
  const encodeAcl = entries => {
    const out = Buffer.alloc(4 + entries.length * 8); out.writeUInt32LE(2);
    for (const [index, [tag, permissions, id = undefinedId]] of entries.entries()) {
      out.writeUInt16LE(tag, 4 + index * 8); out.writeUInt16LE(permissions, 6 + index * 8);
      out.writeUInt32LE(id, 8 + index * 8);
    }
    return out;
  };
  const base = [[1, 7], [4, 5], [32, 5]];
  const named = [[1, 7], [2, 7, process.geteuid()], [4, 5], [16, 7], [32, 5]];
  const setAcl = (path, entries, type = 'default') => testing.testAclFixture(path, type, encodeAcl(entries));
  const removeAcl = (path, type = 'default') => testing.testAclFixture(path, type, new Uint8Array());
  test('Linux default-template parser bounds structure, identities and masked grants', () => {
    for (const value of [base, named, [[1, 0], [4, 0], [16, 0], [32, 0]]]) {
      assert.equal(testing.inspectDefaultAcl(encodeAcl(value)).kind, 'accepted');
    }
    if (process.geteuid() !== 0) assert.equal(testing.inspectDefaultAcl(encodeAcl([
      [1, 7], [2, 7, 0], [2, 7, process.geteuid()], [4, 5], [16, 7], [32, 5],
    ])).kind, 'accepted');
    const rejected = [[], [[1, 7]], [...base, [32, 5]], [[4, 5], [1, 7], [32, 5]],
      [[1, 7], [2, 0, 123456], [4, 5], [16, 0], [32, 5]],
      [[1, 7], [4, 5], [8, 0, 0], [16, 0], [32, 5]],
      [[1, 7], [2, 7, process.geteuid()], [4, 5], [32, 5]],
      [[1, 7], [2, 7, process.geteuid()], [2, 7, process.geteuid()], [4, 5], [16, 7], [32, 5]],
      [[1, 7, 0], [4, 5], [32, 5]], [[1, 7], [2, 7], [4, 5], [16, 7], [32, 5]],
      [[1, 8], [4, 5], [32, 5]], [[1, 7], [4, 7], [32, 5]], [[1, 7], [4, 5], [32, 7]],
      [[1, 7], [4, 5], [64, 0]], Array.from({ length: 65 }, () => [1, 7])];
    for (const value of rejected) code(() => testing.inspectDefaultAcl(encodeAcl(value)), 'unsafe-profile');
    const badVersion = encodeAcl(base); badVersion.writeUInt32LE(3);
    for (const value of [badVersion, encodeAcl(base).subarray(0, 27), Buffer.concat([encodeAcl(base), Buffer.from([0])]), Buffer.alloc(4097)]) {
      code(() => testing.inspectDefaultAcl(value), 'unsafe-profile');
    }
  });
  test('Linux admitted ancestor templates never authorize private or inherited ACLs', t => {
    const parent = directory(t), path = join(parent, 'profile'); mkdirSync(path, { mode: 0o700 });
    setAcl(parent, named);
    assert.deepEqual(Buffer.from(testing.readTestAcl(parent, 'default')), encodeAcl(named));
    const { profile } = opened(t, path); const first = services.files.replaceCAS(profile, key, null, payload(1));
    assert.equal(first.kind, 'published');
    const inherited = join(parent, 'inherited'); mkdirSync(inherited, { mode: 0o700 });
    assert.ok(testing.readTestAcl(inherited, 'access').length > 4);
    assert.deepEqual(Buffer.from(testing.readTestAcl(inherited, 'default')), encodeAcl(named));
    code(() => native.openDirectory(inherited), 'unsafe-profile');
    setAcl(path, base); code(() => services.files.readPrivate(profile, key), 'unsafe-profile'); removeAcl(path);
    // A masked named access entry remains forbidden even though its effective rights are zero.
    const masked = [[1, 6], [2, 7, process.geteuid()], [4, 0], [16, 0], [32, 0]];
    setAcl(join(path, leaf), masked, 'access');
    assert.equal(statSync(join(path, leaf)).mode & 0o077, 0);
    code(() => services.files.readPrivate(profile, key), 'unsafe-profile'); removeAcl(join(path, leaf), 'access');
    setAcl(parent, [[1, 7], [2, 7, process.geteuid()], [4, 0], [16, 0], [32, 0]], 'access');
    code(() => services.files.readPrivate(profile, key), 'unsafe-profile'); removeAcl(parent, 'access');
    const before = readFileSync(join(path, leaf));
    setAcl(parent, [[1, 7], [2, 0, 123456], [4, 5], [16, 0], [32, 5]]);
    code(() => services.files.replaceCAS(profile, key, first.revision, payload(2)), 'unsafe-profile');
    assert.deepEqual(readFileSync(join(path, leaf)), before);
  });
  test('Linux ACL queries fail closed and size/read growth refuses without retry', { timeout: 15000 }, async t => {
    const earlier = directory(t), parent = join(earlier, 'parent'), path = join(parent, 'profile');
    mkdirSync(parent, { mode: 0o700 }); mkdirSync(path, { mode: 0o700 });
    // Install templates after creating children; no inherited ACL obscures the race.
    setAcl(earlier, base); setAcl(parent, base);
    for (const point of ['acl-default-size', 'acl-default-read']) {
      testing.configureTest(point, 'fail'); code(() => testing.openDirectory(path), 'io-unavailable');
    }
    // Preserve the old control's failure: a global pause is consumed too early.
    const unbound = child(t, 'acl-open', path, 'acl-default-read');
    assert.equal(await unbound.line(), 'pause:acl-default-read'); setAcl(parent, named);
    unbound.value.stdin.write('x'); assert.deepEqual(await unbound.result(), { kind: 'opened' }); await unbound.exited;
    setAcl(parent, base);
    const target = statSync(parent, { bigint: true });
    const reader = child(t, 'acl-open', path, 'acl-default-read', parent);
    assert.equal(await reader.line(), `pause:acl-default-read:${target.dev}:${target.ino}`); setAcl(parent, named);
    reader.value.stdin.write('x'); assert.deepEqual(await reader.result(), { code: 'unsafe-profile' }); await reader.exited;
    assert.deepEqual(readdirSync(path), []);
  });
}

if (process.platform === 'darwin') {
  const chmodAcl = args => {
    const value = spawnSync('/bin/chmod', args, { encoding: 'utf8', timeout: 5000 });
    assert.equal(value.error, undefined); assert.equal(value.status, 0, value.stderr);
  };
  test('Darwin exact deny-delete belongs only to ancestors and unknown bits are proven refused', t => {
    const evidence = {};
    for (const [label, command, args] of [
      ['os', '/usr/bin/sw_vers', ['-productVersion']],
      ['sdk', '/usr/bin/xcrun', ['--show-sdk-version']],
      ['compiler', '/usr/bin/clang++', ['--version']],
    ]) {
      const observed = spawnSync(command, args, { encoding: 'utf8', timeout: 5000, maxBuffer: 8192 });
      assert.equal(observed.error, undefined); assert.equal(observed.status, 0, observed.stderr);
      evidence[label] = observed.stdout.trim();
    }
    t.diagnostic(JSON.stringify({ ...evidence, node: process.version, arch: process.arch,
      reviewedLibcSource: '71bbe350ab79eef58113991d817ccc6165061a64' }));
    for (const target of ['acl', 'entry', 'inherited', 'defer', 'no-inherit']) {
      assert.deepEqual(testing.testAclUnknown(target), { kind: 'mutated-and-refused' });
    }
    code(() => testing.testAclUnknown('permission'), 'unsafe-profile');
    const parent = directory(t), path = join(parent, 'profile'); mkdirSync(path, { mode: 0o700 });
    cleanup(t, () => chmodAcl(['-N', parent]));
    chmodAcl(['+a', 'everyone deny delete', parent]);
    const { profile } = opened(t, path); const first = services.files.replaceCAS(profile, key, null, payload(1));
    assert.equal(first.kind, 'published');
    for (const privatePath of [path, join(path, leaf), join(path, descriptorLeaf), join(path, 'writer.lock')]) {
      chmodAcl(['+a', 'everyone deny delete', privatePath]);
      try { code(() => services.files.readPrivate(profile, key), 'unsafe-profile'); }
      finally { chmodAcl(['-N', privatePath]); }
    }
    assert.equal(services.files.readPrivate(profile, key).revision, first.revision);
    const before = readFileSync(join(path, leaf));
    // Every mutation must succeed at the OS layer before classifier refusal counts.
    for (const entries of [
      ['everyone allow read'], ['everyone deny delete,read'], ['user:root deny delete'],
      ['everyone deny delete', 'everyone allow read'], ['everyone allow read', 'everyone deny delete'],
      ['everyone deny delete', 'everyone deny delete'],
      ['everyone deny delete,file_inherit'], ['everyone deny delete,directory_inherit'],
      ['everyone deny delete,file_inherit,only_inherit'], ['everyone deny delete,file_inherit,limit_inherit'],
    ]) {
      chmodAcl(['-N', parent]);
      // Indexed insertion preserves duplicates and deliberately reversed ACE order.
      for (const [index, entry] of entries.entries()) chmodAcl(['+a#', String(index), entry, parent]);
      const observed = spawnSync('/bin/ls', ['-ldne', parent], { encoding: 'utf8', timeout: 5000, maxBuffer: 8192 });
      assert.equal(observed.error, undefined); assert.equal(observed.status, 0, observed.stderr);
      t.diagnostic(JSON.stringify({ requestedEntries: entries, effectiveAcl: observed.stdout.trim() }));
      const stored = observed.stdout.trim().split('\n').slice(1).map(line => {
        const match = /^\s*(\d+):\s+(\S+)\s+(allow|deny)\s+(.+)$/.exec(line);
        assert.ok(match, `Unrecognized stored ACE: ${line}`);
        return { index: Number(match[1]), qualifier: match[2].toUpperCase(), kind: match[3],
          permissions: match[4].split(',').map(value => value.trim()).sort() };
      });
      // Numeric GUIDs and read/list spelling were observed in the retained 0d8c41c target evidence.
      const requested = entries.map((entry, index) => {
        const [principal, kind, permissions] = entry.split(' ');
        assert.ok(principal === 'everyone' || principal === 'user:root');
        return { index, qualifier: principal === 'everyone'
          ? 'ABCDEFAB-CDEF-ABCD-EFAB-CDEF0000000C' : 'FFFFEEEE-DDDD-CCCC-BBBB-AAAA00000000',
          kind, permissions: permissions.split(',').map(value => value === 'read' ? 'list' : value).sort() };
      });
      assert.deepEqual(stored, requested, `Fixture did not store exact ACL ${JSON.stringify(entries)}`);
      assert.throws(() => services.files.replaceCAS(profile, key, first.revision, payload(2)),
        error => error.code === 'unsafe-profile', `Unsupported ACL case ${JSON.stringify(entries)}`);
      assert.deepEqual(readFileSync(join(path, leaf)), before);
    }
  });
}

// The retained IPC bridge is exercised through the unshipped test addon only.
test('IPC retained authority invalidates immediately but keeps daemon lock until reaped', async t => {
  const { nativeProfileFor } = await import('../dist/profile-access.js');
  const { profile, path } = opened(t, directory(t), testServices);
  const held = testServices.lease.tryAcquire(profile, 'daemon');
  assert.equal(held.kind, 'held'); cleanup(t, () => held.lease.close());
  const authority = require('../dist/foundation-test.node').retainIpcAuthorityTest(nativeProfileFor(profile), held.lease);
  cleanup(t, () => authority.close());
  assert.deepEqual(authority.valid(), { profile: true, lease: true });
  authority.revalidate();
  held.lease.close();
  assert.deepEqual(authority.valid(), { profile: true, lease: false });
  const observer = services.profile.openVerified({ directory: path, mode: 'existing' });
  assert.ok('profile' in observer); cleanup(t, () => observer.profile.close());
  assert.equal(services.lease.tryAcquire(observer.profile, 'daemon').kind, 'busy');
  profile.close();
  assert.deepEqual(authority.valid(), { profile: false, lease: false });
  code(() => authority.revalidate(), 'profile-closed');
  assert.equal(services.lease.tryAcquire(observer.profile, 'daemon').kind, 'busy');
  authority.close(); authority.close();
  const replacement = services.lease.tryAcquire(observer.profile, 'daemon');
  assert.equal(replacement.kind, 'held'); cleanup(t, () => replacement.lease.close());
});

test('retained selected-record read runs on a native worker with bounded bytes and held authority', async t => {
  const { nativeProfileFor } = await import('../dist/profile-access.js');
  const { profile } = opened(t, directory(t), testServices);
  const held = testServices.lease.tryAcquire(profile, 'daemon');
  assert.equal(held.kind, 'held'); cleanup(t, () => held.lease.close());
  const authority = require('../dist/foundation-test.node').retainIpcAuthorityTest(nativeProfileFor(profile), held.lease);
  cleanup(t, () => authority.close());
  assert.deepEqual(await authority.readRetainedTest(false, 5000), { kind: 'missing' });
  const record = { namespace: 'runtime', key: 'selected' };
  const payload = Buffer.alloc(4096, 0x61);
  const published = testServices.files.replaceCAS(profile, record, null, payload);
  assert.equal(published.kind, 'published');
  const present = await authority.readRetainedTest(false, 5000);
  assert.equal(present.kind, 'present');
  assert.equal(present.revision, published.revision);
  assert.deepEqual(Buffer.from(present.bytes), payload);
  const writer = testServices.lease.tryAcquire(profile, 'writer');
  assert.equal(writer.kind, 'held');
  assert.deepEqual(await authority.readRetainedTest(false, 5000), { kind: 'busy' });
  writer.lease.close();
  const oversized = testServices.files.replaceCAS(profile, record, published.revision, Buffer.alloc(4097, 0x62));
  assert.equal(oversized.kind, 'published');
  await assert.rejects(authority.readRetainedTest(false, 5000), { message: 'record-too-large' });
  await assert.rejects(authority.readRetainedTest(true, 5000), { message: 'cancelled' });
  await assert.rejects(authority.readRetainedTest(false, 0), { message: 'deadline-expired' });
  for (const budget of [-1, 0.5, Number.NaN, 5001])
    code(() => authority.readRetainedTest(false, budget), 'invalid-argument');
  profile.close();
  await assert.rejects(authority.readRetainedTest(false, 5000), { message: 'profile-closed' });
  assert.equal(require('../dist/foundation.node').retainIpcAuthorityTest, undefined);
});

test('IPC bridge refuses forged, foreign, unbound, wrong-purpose and closed capabilities', async t => {
  const { nativeProfileFor } = await import('../dist/profile-access.js');
  const binding = require('../dist/foundation-test.node');
  const { profile } = opened(t, directory(t), testServices);
  const raw = nativeProfileFor(profile);
  const held = testServices.lease.tryAcquire(profile, 'daemon');
  assert.equal(held.kind, 'held'); cleanup(t, () => held.lease.close());
  code(() => binding.retainIpcAuthorityTest({}, held.lease), 'invalid-argument');
  code(() => binding.retainIpcAuthorityTest(raw, {}), 'invalid-argument');
  const foreign = opened(t);
  code(() => binding.retainIpcAuthorityTest(nativeProfileFor(foreign.profile), held.lease), 'invalid-argument');
  const other = opened(t, directory(t), testServices);
  code(() => binding.retainIpcAuthorityTest(nativeProfileFor(other.profile), held.lease), 'lease-unheld');
  const writer = testServices.lease.tryAcquire(profile, 'writer');
  assert.equal(writer.kind, 'held'); cleanup(t, () => writer.lease.close());
  code(() => binding.retainIpcAuthorityTest(raw, writer.lease), 'lease-unheld');
  writer.lease.close(); held.lease.close();
  code(() => binding.retainIpcAuthorityTest(raw, held.lease), 'lease-unheld');
  const unbound = binding.profiles.openDirectory(directory(t)); cleanup(t, () => unbound.close());
  code(() => binding.retainIpcAuthorityTest(unbound, held.lease), 'profile-unsafe');
  profile.close();
  code(() => binding.retainIpcAuthorityTest(raw, held.lease), 'profile-closed');
});

test('IPC profile accessor preserves private construction and receiver checks', async t => {
  const { nativeProfileFor, ProfileHandle } = await import('../dist/profile-access.js');
  const { profile } = opened(t);
  code(() => nativeProfileFor(Object.create(ProfileHandle.prototype)), 'profile-closed');
  code(() => nativeProfileFor({}), 'invalid-receiver');
  code(() => new ProfileHandle(Symbol('verified-profile'), {}, {}, {}), 'invalid-receiver');
  profile.close();
  code(() => nativeProfileFor(profile), 'profile-closed');
  assert.equal(require('../dist/foundation.node').retainIpcAuthorityTest, undefined);
});
