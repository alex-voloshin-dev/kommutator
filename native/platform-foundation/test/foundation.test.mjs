import assert from 'node:assert/strict';
import { fork, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireLease, openProcess } from '../index.mjs';

const childScript = join(dirname(fileURLToPath(import.meta.url)), 'child.mjs');
function windowsDirectoriesAcl(directories, publicAccess = false) {
  // Use .NET directly: Windows PowerShell may inherit a pwsh PSModulePath in CI.
  const code = [
    "$ErrorActionPreference='Stop'",
    "foreach($path in $env:KOM_FIXTURE_DIRECTORIES.Split([char]10)) {",
    '$acl=New-Object Security.AccessControl.DirectorySecurity',
    '$acl.SetAccessRuleProtection($true,$false)',
    '$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User',
    '$acl.SetOwner($sid)',
    "foreach($principal in @($sid,[Security.Principal.SecurityIdentifier]'S-1-5-18')) { $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($principal,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))) }",
    publicAccess ? "$acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule([Security.Principal.SecurityIdentifier]'S-1-1-0','ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))" : '',
    '([IO.DirectoryInfo]$path).SetAccessControl($acl)',
    'if(-not ([IO.DirectoryInfo]$path).GetAccessControl().AreAccessRulesProtected) { throw "fixture-unprotected" }',
    '}',
  ].filter(Boolean).join(';');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code], {
    env: { ...process.env, KOM_FIXTURE_DIRECTORIES: directories.join('\n') }, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
}
function privateDirectory(t, prefix = 'kom-native-') {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), prefix));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  if (process.platform === 'win32') windowsDirectoriesAcl([directory]);
  else chmodSync(directory, 0o700);
  return directory;
}
async function child(t, ...args) {
  const value = fork(childScript, args, { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  t.after(async () => {
    if (value.exitCode === null && value.signalCode === null) {
      const exited = once(value, 'exit'); value.kill('SIGKILL'); await exited;
    }
  });
  const [message] = await Promise.race([
    once(value, 'message'),
    once(value, 'exit').then(() => { throw new Error('Fixture exited before response'); }),
  ]);
  return { value, message };
}
function throwsCode(fn, expected) { assert.throws(fn, error => error.code === expected); }

test('process identity is exact, stable and closed handles cannot be reused', () => {
  const a = openProcess(process.pid); const b = openProcess(process.pid);
  try {
    const observed = a.snapshot();
    assert.equal(observed.state, 'alive');
    assert.match(observed.birth, /^(windows-filetime-v1:|darwin-v1:|linux-v1:)/);
    assert.deepEqual(observed, b.snapshot());
    a.close(); a.close();
    assert.deepEqual(a.snapshot(), { state: 'closed', birth: null });
    assert.equal(b.snapshot().state, 'alive');
  } finally { a.close(); b.close(); }
});

test('PID and argument validation happens before OS access', () => {
  for (const value of [0, -1, 1.5, NaN, Infinity, '123', 2147483648, {}, null]) throwsCode(() => openProcess(value), 'invalid-pid');
  throwsCode(() => openProcess(), 'invalid-pid');
  throwsCode(() => openProcess(process.pid, 1), 'invalid-pid');
  for (const value of ['', '.', '../x', null, {}, 'x\0y', '\ud800', '\udfff', 'x'.repeat(20_000)]) {
    assert.throws(() => acquireLease(value));
  }
});

test('missing process is never adopted later', () => {
  const processHandle = openProcess(2147483647);
  try {
    assert.deepEqual(processHandle.snapshot(), { state: 'dead', birth: null });
    assert.deepEqual(processHandle.snapshot(), { state: 'dead', birth: null });
  } finally { processHandle.close(); }
});

test('held witness distinguishes confirmed child exit from a live identity', { timeout: 10_000 }, async t => {
  const { value } = await child(t, 'process');
  const witness = openProcess(value.pid);
  try {
    const before = witness.snapshot(); assert.equal(before.state, 'alive');
    const exited = once(value, 'exit'); value.kill('SIGKILL'); await exited;
    assert.deepEqual(witness.snapshot(), { state: 'dead', birth: before.birth });
  } finally { witness.close(); }
});

test('lease has one owner in-process and across processes; explicit release retains file identity', { timeout: 15_000 }, async t => {
  const directory = privateDirectory(t);
  const first = acquireLease(directory);
  try {
    throwsCode(() => acquireLease(directory), 'lease-busy');
    const contender = await child(t, 'lease', directory);
    assert.deepEqual(contender.message, { acquired: false, code: 'lease-busy' });
    const identity = first.identity;
    assert.throws(() => { first.identity = 'changed'; });
    first.close(); first.close();
    const successor = acquireLease(directory);
    try { assert.equal(successor.identity, identity); } finally { successor.close(); }
    assert.equal(statSync(join(directory, 'daemon.lock')).isFile(), true);
  } finally { first.close(); }
});

test('killed lease holder releases OS ownership without deleting the lock file', { timeout: 15_000 }, async t => {
  const directory = privateDirectory(t);
  const holder = await child(t, 'lease', directory);
  assert.equal(holder.message.acquired, true);
  throwsCode(() => acquireLease(directory), 'lease-busy');
  const exited = once(holder.value, 'exit'); holder.value.kill('SIGKILL'); await exited;
  const successor = acquireLease(directory);
  try { assert.equal(successor.identity, holder.message.identity); } finally { successor.close(); }
});

test('private paths with spaces and non-ASCII characters retain stable lease identity', t => {
  const directory = privateDirectory(t, 'kom native тест-');
  const first = acquireLease(directory); const identity = first.identity; first.close();
  const next = acquireLease(directory);
  try { assert.equal(next.identity, identity); } finally { next.close(); }
});

test('invalid borrowed receivers cannot reinterpret native handles', t => {
  const directory = privateDirectory(t);
  const witness = openProcess(process.pid); const lease = acquireLease(directory);
  try {
    throwsCode(() => witness.snapshot.call({}), 'invalid-receiver');
    throwsCode(() => witness.snapshot.call(lease), 'invalid-receiver');
    throwsCode(() => lease.close.call(witness), 'invalid-receiver');
    assert.equal(witness.snapshot().state, 'alive');
    throwsCode(() => acquireLease(directory), 'lease-busy');
  } finally { witness.close(); lease.close(); }
});

test('process handle count is bounded and explicit close restores capacity', () => {
  const handles = [];
  try {
    for (let i = 0; i < 256; ++i) handles.push(openProcess(process.pid));
    throwsCode(() => openProcess(process.pid), 'process-limit');
    handles.pop().close();
    const replacement = openProcess(process.pid); replacement.close();
  } finally { for (const handle of handles) handle.close(); }
});

test('unsafe lock leaves and public parent directories are rejected without mutation', t => {
  const directory = privateDirectory(t);
  mkdirSync(join(directory, 'daemon.lock'));
  assert.throws(() => acquireLease(directory));
  assert.equal(statSync(join(directory, 'daemon.lock')).isDirectory(), true);
  rmdirSync(join(directory, 'daemon.lock'));
  const seed = acquireLease(directory); seed.close();
  const target = join(directory, 'target');
  renameSync(join(directory, 'daemon.lock'), target);
  writeFileSync(target, 'unchanged');
  linkSync(target, join(directory, 'daemon.lock'));
  throwsCode(() => acquireLease(directory), 'unsafe-lock');
  assert.equal(readFileSync(target, 'utf8'), 'unchanged');
  // macOS tmpdir() may itself be private. Never acquire the global temp lock.
  const publicDirectory = privateDirectory(t, 'kom-native-public-');
  if (process.platform === 'win32') windowsDirectoriesAcl([publicDirectory], true);
  else chmodSync(publicDirectory, 0o755);
  assert.throws(() => {
    const unexpected = acquireLease(publicDirectory);
    unexpected.close();
  });
  assert.equal(existsSync(join(publicDirectory, 'daemon.lock')), false);
});

if (process.platform !== 'win32') {
  test('POSIX rejects symlink parent/leaf and insecure leaf permissions', t => {
    const directory = privateDirectory(t);
    const target = join(directory, 'target'); writeFileSync(target, 'unchanged', { mode: 0o600 });
    symlinkSync(target, join(directory, 'daemon.lock'));
    assert.throws(() => acquireLease(directory));
    assert.equal(readFileSync(target, 'utf8'), 'unchanged');
    const alias = join(directory, 'alias'); symlinkSync(directory, alias);
    assert.throws(() => acquireLease(alias));
    rmSync(join(directory, 'daemon.lock'));
    writeFileSync(join(directory, 'daemon.lock'), 'unchanged', { mode: 0o644 });
    throwsCode(() => acquireLease(directory), 'unsafe-lock');
  });
} else {
  test('Windows volume roots are rejected before lock creation', () => {
    const root = parse(process.cwd()).root;
    const leaf = join(root, 'daemon.lock');
    const existed = existsSync(leaf);
    for (const directory of [root, root.slice(0, -1), root + '\\', root + '\\\\']) {
      throwsCode(() => acquireLease(directory), 'invalid-directory');
      assert.equal(existsSync(leaf), existed);
    }
  });
  test('Windows process access denial is unknown, not dead', { timeout: 15_000 }, async t => {
    const script = readFileSync(new URL('./denied-process.ps1', import.meta.url), 'utf8');
    const env = { ...process.env };
    // Do not inherit pwsh's module paths into Windows PowerShell's Add-Type.
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    holder.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-8192); });
    const exited = once(holder, 'exit');
    t.after(async () => {
      if (holder.exitCode === null && holder.signalCode === null) holder.kill('SIGKILL');
      await exited;
    });
    const lines = createInterface({ input: holder.stdout });
    t.after(() => lines.close());
    const [line] = await Promise.race([
      once(lines, 'line'),
      exited.then(() => { throw new Error(`Denied-process fixture exited before readiness: ${stderr}`); }),
    ]);
    const pid = Number(line);
    assert.equal(pid, holder.pid, 'fixture must report its own live process');
    const harness = fileURLToPath(new URL('../dist/denial-harness.exe', import.meta.url));
    const observed = spawnSync(harness, [String(pid)], { encoding: 'utf8', timeout: 5000, maxBuffer: 8192 });
    assert.equal(observed.error, undefined);
    assert.equal(observed.status, 0, observed.stderr);
    assert.deepEqual(JSON.parse(observed.stdout), {
      fresh_open_error: 5,
      snapshots: [{ state: 'unknown', birth: null }, { state: 'unknown', birth: null }],
      primary_unchanged: true,
      thread_restored: true,
    });
    holder.stdin.end('exit\n');
    const [code] = await exited;
    assert.equal(code, 0, stderr);
  });
  test('Windows rejects a junction parent and denies lock file replacement while held', t => {
    const directory = privateDirectory(t);
    const alias = join(directory, 'alias'); symlinkSync(directory, alias, 'junction');
    assert.throws(() => acquireLease(alias));
    const lease = acquireLease(directory);
    try { assert.throws(() => rmSync(join(directory, 'daemon.lock'))); }
    finally { lease.close(); }
  });
}


if (process.platform === 'linux') {
  test('Linux control does not classify an unreaped zombie as alive', { timeout: 10_000 }, async t => {
    const holder = spawn('python3', ['-c', [
      'import os,signal,sys',
      'signal.alarm(8)',
      'pid=os.fork()',
      'if pid == 0: os._exit(0)',
      'print(pid, flush=True)',
      'sys.stdin.readline()',
      'os.waitpid(pid, 0)',
    ].join('\n')], { stdio: ['pipe', 'pipe', 'pipe'] });
    t.after(async () => {
      if (holder.exitCode === null && holder.signalCode === null) {
        const exited = once(holder, 'exit'); holder.stdin.end('reap\n'); await exited;
      }
    });
    const lines = createInterface({ input: holder.stdout });
    const [line] = await once(lines, 'line'); lines.close();
    const pid = Number(line); assert.ok(Number.isSafeInteger(pid) && pid > 0);
    let zombie = false;
    for (let attempt = 0; attempt < 100; ++attempt) {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      if (stat.slice(stat.lastIndexOf(')') + 1).trim().startsWith('Z ')) { zombie = true; break; }
      await delay(10);
    }
    assert.equal(zombie, true, 'fixture must establish an unreaped zombie');
    const witness = openProcess(pid);
    try { assert.equal(witness.snapshot().state, 'dead'); } finally { witness.close(); }
  });
}


test('failed contenders do not consume lease capacity or release the live owner', t => {
  const directory = privateDirectory(t);
  const owner = acquireLease(directory);
  try {
    for (let i = 0; i < 100; ++i) throwsCode(() => acquireLease(directory), 'lease-busy');
    const identity = owner.identity;
    owner.close();
    const successor = acquireLease(directory);
    try { assert.equal(successor.identity, identity); } finally { successor.close(); }
  } finally { owner.close(); }
});

test('GC finalizers release an abandoned lease and process capacity in a separate runtime', { timeout: 20_000 }, t => {
  const directory = privateDirectory(t);
  const source = `
    import assert from 'node:assert/strict';
    import { setTimeout as delay } from 'node:timers/promises';
    import { acquireLease, openProcess } from ${JSON.stringify(new URL('../index.mjs', import.meta.url).href)};
    const directory = process.argv[1];
    let identity;
    (() => {
      const lease = acquireLease(directory);
      identity = lease.identity;
      for (let i = 0; i < 256; ++i) openProcess(process.pid);
    })();
    let recovered = false;
    for (let attempt = 0; attempt < 100; ++attempt) {
      global.gc();
      await delay(10);
      let lease;
      let witness;
      try {
        lease = acquireLease(directory);
        witness = openProcess(process.pid);
        assert.equal(lease.identity, identity);
        assert.equal(witness.snapshot().state, 'alive');
        recovered = true;
      } catch (error) {
        if (!['lease-busy', 'process-limit'].includes(error.code)) throw error;
      } finally { witness?.close(); lease?.close(); }
      if (recovered) break;
    }
    assert.equal(recovered, true, 'finalizers must restore capacity and release OS ownership');
  `;
  const result = spawnSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', source, directory], {
    encoding: 'utf8', timeout: 15_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
});

test('lease capacity is bounded and close restores a slot without changing the lock', t => {
  const root = privateDirectory(t);
  const directories = Array.from({ length: 65 }, (_, i) => join(root, String(i)));
  for (const directory of directories) mkdirSync(directory, { mode: 0o700 });
  if (process.platform === 'win32') windowsDirectoriesAcl(directories);
  const leases = [];
  try {
    for (const directory of directories.slice(0, 64)) leases.push(acquireLease(directory));
    const extra = directories[64];
    throwsCode(() => acquireLease(extra), 'lease-limit');
    assert.equal(existsSync(join(extra, 'daemon.lock')), false);
    leases.pop().close();
    const next = acquireLease(extra); next.close();
  } finally { for (const lease of leases) lease.close(); }
});
