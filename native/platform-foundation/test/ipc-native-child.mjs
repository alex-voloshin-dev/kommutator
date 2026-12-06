// Process controls run the actual addon reactor. Linux's fault addon uses an
// explicitly synthetic in-memory backend; target builds use their native OS I/O.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { parentPort } from 'node:worker_threads';
import { makePrivateTestDirectory } from './ipc-test-directory.mjs';
const mode = process.argv[2] ?? 'roundtrip';
const require = createRequire(import.meta.url);
const native = require(`../dist/${process.env.KOM_NATIVE_FIXTURE_ADDON ?? 'foundation-test.node'}`);
async function within(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms);
    })]);
  } finally { clearTimeout(timer); }
}
if (mode === 'import-only') {
  console.log('PASS import-only');
} else {
  const directory = makePrivateTestDirectory(join(homedir(), '.kipc-'));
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
        if (mode === 'idle-profile-terminal') {
          let readable = 0, eof = 0;
          client.setReadable(() => { ++readable; });
          client.onEof(() => { ++eof; });
          assert.equal(client.state, 'open');
          assert.equal(client.claimRequest(), true);
          console.log('PASS idle-profile pair open with no pending read');
          raw.close();
          assert.equal(await within(client.closed, 2000, 'idle client profile terminal deadline'), 'profile-closed');
          assert.equal(await within(server.closed, 2000, 'idle server profile terminal deadline'), 'profile-closed');
          assert.equal(await within(listener.closed, 2000, 'idle listener profile terminal deadline'), 'profile-closed');
          assert.equal(client.state, 'closed');
          assert.equal(client.claimRequest(), false);
          assert.throws(() => client.read(1, 1000), { code: 'closed' });
          assert.throws(() => client.write(new Uint8Array([1]), 1000), { code: 'closed' });
          const callbacks = [readable, eof];
          await new Promise(resolve => setTimeout(resolve, 20));
          assert.deepEqual([readable, eof], callbacks);
          assert.deepEqual(callbacks, [0, 0], 'hard profile closure cannot deliver stale idle callbacks');
          console.log('PASS idle-profile terminal and admission fence');
        } else if (mode === 'idle-eof-terminal') {
          let readable = 0, eof = 0;
          client.setReadable(() => { ++readable; });
          let resolveNotice;
          const notice = new Promise(resolve => { resolveNotice = resolve; });
          client.onEof(() => {
            ++eof;
            const state = client.state, admitted = client.claimRequest();
            let writeCode;
            try { client.write(new Uint8Array([1]), 1000); }
            catch (error) { writeCode = error.code; }
            // No read existed before the idle EOF notification. A read begun
            // here drains the empty stream and permits its terminal barrier.
            resolveNotice({ state, admitted, writeCode, read: client.read(1, 1000).promise });
          });
          assert.equal(client.state, 'open');
          assert.equal(client.claimRequest(), true);
          console.log('PASS idle-eof pair open with no pending read or buffered data');
          await server.close();
          const observed = await within(notice, 1500, 'idle peer EOF notice deadline');
          assert.equal(eof, 1, 'idle EOF must notify once before terminal close');
          assert.equal(observed.state, 'eof-draining');
          assert.equal(observed.admitted, false);
          assert.equal(observed.writeCode, 'eof');
          assert.equal(await within(observed.read, 1500, 'idle EOF drain deadline'), null);
          assert.equal(await within(client.closed, 1500, 'idle EOF terminal deadline'), 'eof');
          assert.equal(client.claimRequest(), false);
          const callbacks = [readable, eof];
          await new Promise(resolve => setTimeout(resolve, 20));
          assert.deepEqual([readable, eof], callbacks, 'no stale idle callback after EOF terminal');
          assert.equal(eof, 1);
          console.log('PASS idle-eof terminal and admission fence');
        } else if (mode === 'lease-close' || mode === 'profile-close') {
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
