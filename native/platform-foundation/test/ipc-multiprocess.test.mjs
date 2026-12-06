import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fork, spawnSync } from 'node:child_process';
import { mkdtempSync, chmodSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

const target = process.platform === 'darwin' || process.platform === 'win32';
test('native target: two independent clients retain distinct births and independent streams', {
  skip: !target && 'Linux synthetic IPC cannot establish cross-process target evidence', timeout: 60000,
}, async t => {
  const native = createRequire(import.meta.url)('../dist/foundation.node');
  const directory = mkdtempSync(join(homedir(), '.kipc-multi-'));
  const clients = [], streams = [];
  let raw, lease, listener, failure;
  const terminate = () => { for (const item of clients) if (item.child.exitCode === null && item.child.signalCode === null) item.child.kill(); };
  t.signal.addEventListener('abort', terminate, { once: true });
  function startClient(label, serverBirth) {
    const child = fork(new URL('./ipc-multiprocess-client.mjs', import.meta.url),
      [directory, String(process.pid), serverBirth, label], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    const messages = [], waiters = [];
    let ended, stderr = '';
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-8192); });
    const fail = error => { ended = error; for (const waiter of waiters.splice(0)) waiter.reject(error); };
    child.on('message', value => { const waiter = waiters.shift(); if (waiter) waiter.resolve(value); else messages.push(value); });
    child.on('error', fail);
    const exited = new Promise(resolve => child.once('exit', (code, signal) => {
      fail(new Error(`Client ${label} exited: ${code}/${signal}; ${stderr}`)); resolve({ code, signal });
    }));
    const item = { child, exited, label,
      receive: async type => {
        const message = messages.length ? messages.shift() : ended ? await Promise.reject(ended) :
          await new Promise((resolve, reject) => waiters.push({ resolve, reject }));
        assert.equal(message.type, type); assert.equal(message.label, label); return message;
      },
      send: message => new Promise((resolve, reject) => child.send(message, error => error ? reject(error) : resolve())),
    };
    clients.push(item); return item;
  }
  async function round(item, stream, value) {
    await item.send({ type: 'round', value });
    let bytes;
    do { bytes = await stream.read(1, 5000).promise; } while (bytes?.length === 0);
    assert.notEqual(bytes, null); assert.deepEqual([...bytes], [value]);
    await stream.write(new Uint8Array([value ^ 255]), 5000).promise;
    assert.equal((await item.receive('round-complete')).value, value);
  }
  try {
    if (process.platform === 'win32') {
      const script = "$ErrorActionPreference='Stop';$p=$env:KOM_IPC_TEST_DIRECTORY;$a=New-Object Security.AccessControl.DirectorySecurity;$a.SetAccessRuleProtection($true,$false);$s=[Security.Principal.WindowsIdentity]::GetCurrent().User;$a.SetOwner($s);foreach($i in @($s,[Security.Principal.SecurityIdentifier]'S-1-5-18')){$a.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($i,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))};([IO.DirectoryInfo]$p).SetAccessControl($a)";
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        env: { ...process.env, KOM_IPC_TEST_DIRECTORY: directory }, encoding: 'utf8', timeout: 10000,
      });
      assert.ifError(result.error); assert.equal(result.status, 0, result.stderr);
    } else chmodSync(directory, 0o700);
    raw = native.profiles.openDirectory(directory);
    const scope = raw.inspect();
    const descriptor = { format: 'native-profile-v1', profile_id: randomUUID(), platform: scope.platform,
      environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity,
      host: `multi-${randomBytes(16).toString('hex')}` };
    assert.equal(raw.initializeDescriptor(new TextEncoder().encode(JSON.stringify(descriptor))).kind, 'published');
    const held = raw.tryAcquire('daemon'); assert.equal(held.kind, 'held'); lease = held.lease;
    const own = native.openProcess(process.pid); const serverBirth = own.snapshot().birth; own.close();
    listener = await native.ipc.listen(raw, lease, 5000, 5000).promise;
    // Both clients remain alive concurrently; sequential admission avoids relying on accept ordering.
    for (const label of ['A', 'B']) {
      const accepting = listener.accept(5000).promise;
      accepting.catch(() => {});
      const item = startClient(label, serverBirth);
      const [stream, ready] = await Promise.all([accepting, item.receive('ready')]); streams.push(stream);
      assert.equal(stream.facts.pid, item.child.pid); assert.equal(stream.facts.pid, ready.pid);
      assert.equal(stream.facts.birth, ready.birth); assert.equal(stream.facts.principal, scope.principal);
      assert.equal(stream.facts.profileId, descriptor.profile_id);
      const observed = native.openProcess(item.child.pid);
      try { assert.equal(observed.snapshot().birth, stream.facts.birth); } finally { observed.close(); }
      assert.equal(await stream.recheck(5000).promise, 'alive');
    }
    assert.notEqual(streams[0].facts.pid, streams[1].facts.pid);
    assert.notEqual(streams[0].facts.birth, streams[1].facts.birth);
    assert.notEqual(streams[0].facts.pid, process.pid);
    assert.notEqual(streams[1].facts.pid, process.pid);
    await Promise.all([round(clients[0], streams[0], 17), round(clients[1], streams[1], 93)]);
    await clients[0].send({ type: 'quit' }); await clients[0].receive('closed');
    assert.deepEqual(await clients[0].exited, { code: 0, signal: null });
    await streams[0].close(); await streams[0].closed;
    assert.equal(await streams[1].recheck(5000).promise, 'alive');
    await round(clients[1], streams[1], 141);
    await clients[1].send({ type: 'quit' }); await clients[1].receive('closed');
    assert.deepEqual(await clients[1].exited, { code: 0, signal: null });
    console.log('PASS distinct target peers; second stream usable after first normal exit');
  } catch (error) { failure = error; } finally {
    try {
      terminate();
      await Promise.all(clients.map(item => item.exited));
      for (const stream of streams) await stream.close();
      if (listener) await listener.close();
      await Promise.all([...streams, ...(listener ? [listener] : [])].map(value => value.closed));
      for (const value of [...streams, ...(listener ? [listener] : [])]) {
        for (let i = 0; i < 400 && await value.close() !== 'closed'; ++i) await new Promise(resolve => setTimeout(resolve, 5));
        assert.equal(await value.close(), 'closed', 'native ownership must be reaped before profile removal');
      }
      lease?.close(); raw?.close();
      rmSync(directory, { recursive: true, force: true });
    } catch (cleanupError) {
      failure = failure ? new AggregateError([failure, cleanupError], 'Native multiprocess fixture and cleanup failed') : cleanupError;
    } finally { t.signal.removeEventListener('abort', terminate); }
  }
  if (failure) throw failure;
});
