// Raw same-principal peers exercise the ordinary target transport before any RPC bytes.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { makePrivateTestDirectory } from './ipc-test-directory.mjs';

const mode = process.argv[2];
assert.ok(process.platform === 'darwin' || process.platform === 'win32');
const native = createRequire(import.meta.url)('../dist/foundation.node');
const directory = makePrivateTestDirectory(join(homedir(), '.kipc-prelude-'));
let raw, lease, listener, socket, socketClosed, server, accept, failure;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function within(promise, ms, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })]);
  } finally { clearTimeout(timer); }
}
const frame = fields => {
  const body = Buffer.from(JSON.stringify(fields), 'ascii');
  assert.ok(body.length > 0 && body.length <= 512);
  const prefix = Buffer.alloc(4); prefix.writeUInt32BE(body.length);
  return Buffer.concat([prefix, body]);
};
function differentBirth(birth) {
  if (birth.startsWith('windows-filetime-v1:')) {
    const value = BigInt(birth.slice('windows-filetime-v1:'.length));
    return `windows-filetime-v1:${value === 1n ? 2n : value - 1n}`;
  }
  const parts = birth.split(':');
  assert.equal(parts[0], 'darwin-v1');
  const micros = Number(parts[3]);
  parts[3] = String(micros === 0 ? 1 : micros - 1);
  return parts.join(':');
}
function frames(connection) {
  let buffered = Buffer.alloc(0), pending;
  connection.on('data', chunk => {
    buffered = Buffer.concat([buffered, chunk]);
    assert.ok(buffered.length <= 1024, 'raw fixture received excess prelude bytes');
    pending?.();
  });
  return async () => {
    while (buffered.length < 4 || buffered.length < 4 + buffered.readUInt32BE(0)) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending = undefined; reject(new Error('raw prelude response deadline')); }, 1500);
        pending = () => { clearTimeout(timer); pending = undefined; resolve(); };
      });
    }
    const length = buffered.readUInt32BE(0);
    assert.ok(length > 0 && length <= 512);
    const body = buffered.subarray(4, 4 + length);
    buffered = buffered.subarray(4 + length);
    return JSON.parse(body.toString('ascii'));
  };
}
async function closeNative(value) {
  if (!value) return;
  await value.close(); await value.closed;
  for (let i = 0; i < 400 && await value.close() !== 'closed'; ++i) await wait(5);
  assert.equal(await value.close(), 'closed', 'native close must finish before profile removal');
}
try {
  raw = native.profiles.openDirectory(directory);
  const scope = raw.inspect();
  const descriptor = { format: 'native-profile-v1', profile_id: randomUUID(), platform: scope.platform,
    environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity,
    host: `prelude-${randomBytes(16).toString('hex')}` };
  assert.equal(raw.initializeDescriptor(new TextEncoder().encode(JSON.stringify(descriptor))).kind, 'published');
  const held = raw.tryAcquire('daemon'); assert.equal(held.kind, 'held'); lease = held.lease;
  const own = native.openProcess(process.pid); const birth = own.snapshot().birth; own.close();
  const endpoint = process.platform === 'darwin' ? join(directory, 'agentd-native-v1.sock') :
    `\\\\.\\pipe\\kommutator-native-v1-${createHash('sha256').update(JSON.stringify([
      'native-ipc-v1', scope.environment, scope.principal, descriptor.profile_id, scope.directoryIdentity,
    ])).digest('hex')}`;
  listener = await native.ipc.listen(raw, lease, 5000, mode === 'trickle' ? 800 : 4000).promise;
  accept = listener.accept(1900).promise;
  // Keep the rejection observed while the malformed raw client is still active.
  accept.catch(() => {});
  socket = createConnection(endpoint);
  socketClosed = new Promise(resolve => socket.once('close', resolve));
  const errors = []; socket.on('error', error => errors.push(error));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('raw client connect deadline')), 1500);
    socket.once('connect', () => { clearTimeout(timer); resolve(); });
    socket.once('error', error => { clearTimeout(timer); reject(error); });
  });
  console.log('PASS raw target connection established');
  const connectedAt = performance.now();
  const nonce = randomBytes(32).toString('hex');
  const hello = ['kom-native-ipc-v1', 'client', descriptor.profile_id, process.pid, birth, nonce];
  if (mode === 'oversized-length') socket.write(Buffer.from([0, 0, 2, 1]));
  else if (mode === 'zero-length') socket.write(Buffer.from([0, 0, 0, 0]));
  else if (mode === 'trickle') {
    const start = performance.now();
    socket.write(Buffer.from([0, 0, 0, 100, 91]));
    for (let i = 0; i < 4; ++i) {
      await wait(150);
      if (!socket.destroyed) socket.write(Buffer.from([32]));
    }
    await within(socketClosed, 650, 'partial prelude renewed its fixed admission deadline');
    assert.ok(performance.now() - start < 1250, 'partial prelude exceeded the original deadline budget');
    console.log('PASS partial trickle did not renew native deadline');
  }
  else if (mode === 'wrong-version') socket.write(frame(['kom-native-ipc-v2', ...hello.slice(1)]));
  else if (mode === 'wrong-role') socket.write(frame(['kom-native-ipc-v1', 'ready', nonce, nonce]));
  else if (mode === 'wrong-profile') socket.write(frame([hello[0], hello[1], randomUUID(), ...hello.slice(3)]));
  else if (mode === 'wrong-pid') socket.write(frame([hello[0], hello[1], hello[2], process.pid + 1, ...hello.slice(4)]));
  else if (mode === 'wrong-birth') socket.write(frame([...hello.slice(0, 4), differentBirth(birth), nonce]));
  else if (mode === 'bad-nonce') socket.write(frame([...hello.slice(0, 5), 'A'.repeat(64)]));
  else if (mode === 'noncanonical-json') {
    const body = Buffer.from(`${JSON.stringify(hello).slice(0, -1)} ]`, 'ascii');
    const prefix = Buffer.alloc(4); prefix.writeUInt32BE(body.length); socket.write(Buffer.concat([prefix, body]));
  } else if (mode === 'wrong-confirm' || mode === 'fragmented-confirm-data') {
    const receive = frames(socket);
    const encoded = frame(hello);
    socket.write(encoded.subarray(0, 2)); await wait(2);
    socket.write(encoded.subarray(2, 7)); await wait(2);
    socket.write(encoded.subarray(7));
    const response = await receive();
    assert.equal(response[0], 'kom-native-ipc-v1'); assert.equal(response[1], 'server');
    assert.equal(response[2], descriptor.profile_id); assert.equal(response[3], process.pid);
    assert.equal(response[4], birth); assert.equal(response[5], nonce);
    console.log('PASS fragmented client hello and verified server response');
    if (mode === 'wrong-confirm') {
      const wrong = `${response[6][0] === '0' ? '1' : '0'}${response[6].slice(1)}`;
      socket.write(frame(['kom-native-ipc-v1', 'confirm', wrong]));
    } else {
      socket.write(Buffer.concat([frame(['kom-native-ipc-v1', 'confirm', response[6]]), Buffer.from([17, 23])]));
      const ready = await receive();
      assert.deepEqual(ready, ['kom-native-ipc-v1', 'ready', nonce, response[6]]);
      server = await accept;
      const bytes = [];
      while (bytes.length < 2) {
        const data = await server.read(2 - bytes.length, 1000).promise;
        assert.notEqual(data, null);
        bytes.push(...data);
      }
      assert.deepEqual(bytes, [17, 23]);
      console.log('PASS confirmation and application bytes coalesced without prelude confusion');
    }
  } else throw new Error(`unexpected mode: ${mode}`);
  if (mode !== 'fragmented-confirm-data') {
    await within(socketClosed, mode === 'trickle' ? 650 : 1500, 'bad prelude did not close raw peer');
    if (mode !== 'trickle') {
      assert.ok(performance.now() - connectedAt < 2000,
        'raw peer closure must precede the four-second admission deadline');
    }
    assert.ok(errors.every(error => ['ECONNRESET', 'EPIPE'].includes(error.code)),
      `raw peer failed after connection: ${errors.map(error => error.code).join(',')}`);
    const accepted = await accept.then(() => true, error => {
      assert.equal(error.code, 'timeout', 'accept waiter must expire without a published peer'); return false;
    });
    assert.equal(accepted, false, 'bad prelude must not publish a peer');
    console.log(`PASS ${mode} raw peer closed without published connection`);
  }
} catch (error) { failure = error;
} finally {
  const cleanupErrors = [];
  async function cleanup(action) {
    try { await action(); } catch (error) { cleanupErrors.push(error); }
  }
  await cleanup(async () => { if (socket) { socket.destroy(); await socketClosed; } });
  await cleanup(() => closeNative(server));
  await cleanup(() => closeNative(listener));
  await cleanup(() => lease?.close());
  await cleanup(() => raw?.close());
  await cleanup(() => rmSync(directory, { recursive: true, force: true }));
  if (cleanupErrors.length) failure = new AggregateError(
    failure ? [failure, ...cleanupErrors] : cleanupErrors, 'Native prelude fixture or cleanup failed');
}
if (failure) throw failure;
