// Process controls run the actual addon reactor. Linux's fault addon uses an
// explicitly synthetic in-memory backend; target builds use their native OS I/O.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, chmodSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parentPort } from 'node:worker_threads';
const mode = process.argv[2] ?? 'roundtrip';
const require = createRequire(import.meta.url);
const native = require(`../dist/${process.env.KOM_NATIVE_FIXTURE_ADDON ?? 'foundation-test.node'}`);
if (mode === 'import-only') {
  console.log('PASS import-only');
} else {
  const directory = mkdtempSync(join(homedir(), '.kipc-'));
  if (process.platform === 'win32') {
    const script = "$ErrorActionPreference='Stop';$p=$env:KOM_IPC_TEST_DIRECTORY;$a=New-Object Security.AccessControl.DirectorySecurity;$a.SetAccessRuleProtection($true,$false);$s=[Security.Principal.WindowsIdentity]::GetCurrent().User;$a.SetOwner($s);foreach($i in @($s,[Security.Principal.SecurityIdentifier]'S-1-5-18')){$a.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($i,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))};([IO.DirectoryInfo]$p).SetAccessControl($a)";
    const out = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, KOM_IPC_TEST_DIRECTORY: directory }, encoding: 'utf8', timeout: 10000,
    });
    assert.ifError(out.error); assert.equal(out.status, 0, out.stderr);
  } else chmodSync(directory, 0o700);
  const raw = native.profiles.openDirectory(directory);
  const scope = raw.inspect();
  const descriptor = { format: 'native-profile-v1', profile_id: randomUUID(), platform: scope.platform,
    environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity,
    host: `ipc-${randomBytes(16).toString('hex')}` };
  assert.equal(raw.initializeDescriptor(new TextEncoder().encode(JSON.stringify(descriptor))).kind, 'published');
  const lease = raw.tryAcquire('daemon').lease;
  const witness = native.openProcess(process.pid);
  const birth = witness.snapshot().birth; witness.close();
  const cleanup = () => { lease.close(); raw.close(); rmSync(directory, { recursive: true, force: true }); };
  if (mode.startsWith('init-failure-')) {
    native.ipc.configureInitializationTest(Number(mode.slice(-1)));
    assert.throws(() => native.ipc.listen(raw, lease, 1000, 1000), { code: 'resource-limit' });
    cleanup(); console.log('PASS initialization-failure-cleanup');
  } else if (mode === 'env-refused') {
    assert.throws(() => native.ipc.listen(raw, lease, 1000, 1000), { code: 'resource-limit' });
    cleanup(); parentPort?.postMessage({ refused: true });
  } else if (mode === 'failed-connect') {
    await assert.rejects(native.ipc.connect(raw, process.pid, birth, 500).promise, { code: 'io-unavailable' });
    cleanup(); console.log('PASS failed-connect');
  } else if (mode === 'unsupported') {
    assert.throws(() => native.ipc.listen(raw, lease, 1000, 1000), { code: 'unsupported-platform' });
    cleanup(); console.log('PASS production-unsupported');
  } else {
    const listener = await native.ipc.listen(raw, lease, 2000, 2000).promise;
    console.log('PASS listener-ready');
    if (mode === 'live' || mode === 'worker-live') {
      parentPort?.postMessage({ ready: true, directory });
      console.log('PASS idle-live-resource');
      if (mode === 'live') console.log(`FIXTURE ${JSON.stringify({ directory })}`);
    } else {
      const accept = listener.accept(2000).promise;
      const client = await native.ipc.connect(raw, process.pid, birth, 2000).promise;
      const server = await accept;
      console.log('PASS peer-prelude');
      const closeAll = async () => {
        await client.close(); await server.close(); await listener.close();
        await Promise.all([client.closed, server.closed, listener.closed]);
        for (let i = 0; i < 200; ++i) {
          if (await listener.close() === 'closed' && await client.close() === 'closed' && await server.close() === 'closed') return;
          await new Promise(resolve => setTimeout(resolve, 5));
        }
        throw new Error('cleanup never reaped');
      };
      try {
        if (mode === 'lease-close' || mode === 'profile-close') {
          if (mode === 'lease-close') lease.close(); else raw.close();
          assert.equal(await listener.closed, mode === 'lease-close' ? 'lease-unheld' : 'profile-closed');
          assert.equal(await server.closed, mode === 'lease-close' ? 'lease-unheld' : 'profile-closed');
          console.log(`PASS ${mode}-idle-invalidation`);
        } else if (mode === 'eof-drain') {
          await server.write(new TextEncoder().encode('final\n'), 1000).promise;
          // Windows DisconnectNamedPipe may discard bytes not yet received.
          // Establish that the final bytes reached the client before server close.
          let data = process.platform === 'win32' ? await client.read(16384, 1000).promise : new Uint8Array();
          await server.close();
          for (;;) {
            const bytes = await client.read(16384, 1000).promise;
            if (bytes === null) break;
            const merged = new Uint8Array(data.length + bytes.length); merged.set(data); merged.set(bytes, data.length); data = merged;
          }
          assert.equal(new TextDecoder().decode(data), 'final\n');
          assert.equal(await client.closed, 'eof');
          console.log('PASS preceding-data-before-eof');
        } else if (mode === 'frame-owner') {
          const writer = client.acquireWriter(4, 1000);
          await writer.write(new Uint8Array([1, 2]), 1000).promise;
          assert.throws(() => client.acquireWriter(1, 1000), { code: 'resource-limit' });
          assert.throws(() => writer.write(new Uint8Array([3, 4]), 1000), { code: 'invalid-argument' });
          assert.equal(await client.closed, 'io-unavailable');
          console.log('PASS frame-newline-and-exclusive-owner');
        } else {
          await client.write(new Uint8Array([1, 2, 3]), 1000).promise;
          let received;
          do { received = await server.read(16, 1000).promise; } while (received?.length === 0);
          assert.deepEqual([...received], [1, 2, 3]);
          assert.equal(await client.recheck(1000).promise, 'alive');
          console.log('PASS transfer-and-witness');
        }
      } finally { await closeAll(); cleanup(); }
      console.log('PASS final-close');
    }
  }
}
