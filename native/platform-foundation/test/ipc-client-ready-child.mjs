// A raw target server reaches the client's confirmation boundary, then withholds
// or corrupts READY. The installed addon is the client under test.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { chmodSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { makePrivateTestDirectory } from './ipc-test-directory.mjs';

const mode = process.argv[2];
assert.ok(['missing-ready', 'invalid-ready', 'delayed-ready', 'ready-with-data'].includes(mode));
assert.ok(process.platform === 'darwin' || process.platform === 'win32');
const native = createRequire(import.meta.url)(mode === 'ready-with-data' ?
  '../dist/foundation-test.node' : '../dist/foundation.node');
const directory = makePrivateTestDirectory(join(homedir(), '.kipc-ready-'));
let profile, server, helper, rawSocket, client;
let helperOutput = '', helperError = '';
let helperExit;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function within(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms);
    })]);
  } finally { clearTimeout(timer); }
}
function frame(fields) {
  const body = Buffer.from(JSON.stringify(fields), 'ascii');
  assert.ok(body.length > 0 && body.length <= 512);
  const prefix = Buffer.alloc(4); prefix.writeUInt32BE(body.length);
  return Buffer.concat([prefix, body]);
}
function reader(socket) {
  let buffered = Buffer.alloc(0), finished = false, error, pending;
  const pump = () => {
    if (!pending) return;
    if (buffered.length >= 4) {
      const length = buffered.readUInt32BE(0);
      if (length === 0 || length > 512) {
        const current = pending; pending = undefined;
        current.reject(new Error('raw client sent invalid frame length')); return;
      }
      if (buffered.length >= 4 + length) {
        const current = pending; pending = undefined;
        const body = buffered.subarray(4, 4 + length);
        buffered = buffered.subarray(4 + length);
        current.resolve(JSON.parse(body.toString('ascii'))); return;
      }
    }
    if (finished || error) {
      const current = pending; pending = undefined;
      current.reject(error ?? new Error('raw client closed before confirmation'));
    }
  };
  socket.on('data', chunk => {
    buffered = Buffer.concat([buffered, chunk]);
    if (buffered.length > 1024) error = new Error('raw client sent excess prelude bytes');
    pump();
  });
  socket.on('close', () => { finished = true; pump(); });
  socket.on('error', cause => { error = cause; pump(); });
  return () => new Promise((resolve, reject) => { pending = { resolve, reject }; pump(); });
}
function ownBirth(pid) {
  const process = native.openProcess(pid);
  try { return process.snapshot().birth; } finally { process.close(); }
}
let stageResolve, stageReject;
const stage = new Promise((resolve, reject) => { stageResolve = resolve; stageReject = reject; });
stage.catch(() => {});
const stageMarkers = [];
async function macServerConversation(socket, profileId, birth) {
  rawSocket = socket;
  const next = reader(socket);
  const hello = await within(next(), 2000, 'raw client hello deadline');
  assert.deepEqual(hello.slice(0, 5), ['kom-native-ipc-v1', 'client', profileId, process.pid, birth]);
  assert.match(hello[5], /^[0-9a-f]{64}$/);
  stageMarkers.push('raw-client-hello-verified');
  const nonce = randomBytes(32).toString('hex');
  socket.write(frame(['kom-native-ipc-v1', 'server', profileId, process.pid, birth, hello[5], nonce]));
  assert.deepEqual(await within(next(), 2000, 'raw client confirmation deadline'),
    ['kom-native-ipc-v1', 'confirm', nonce]);
  stageMarkers.push('raw-client-confirmation-verified');
  stageResolve();
  if (mode === 'ready-with-data') {
    socket.write(Buffer.concat([frame(['kom-native-ipc-v1', 'ready', hello[5], nonce]),
      Buffer.from([17, 23])]));
    stageMarkers.push('ready-and-application-bytes-submitted-together');
    await wait(1300);
  } else if (mode === 'invalid-ready') {
    const wrong = `${hello[5][0] === '0' ? '1' : '0'}${hello[5].slice(1)}`;
    socket.write(frame(['kom-native-ipc-v1', 'ready', wrong, nonce]));
    stageMarkers.push('invalid-ready-sent');
    // Withhold EOF beyond the client's deadline, so peer-unverified must
    // result from bad READY rather than the raw server closing the socket.
    await wait(1300);
  } else if (mode === 'delayed-ready') {
    await wait(1300);
    stageMarkers.push('late-ready-attempted');
    socket.write(frame(['kom-native-ipc-v1', 'ready', hello[5], nonce]));
  } else stageMarkers.push('ready-withheld-after-confirmation');
}
let failure;
try {
  profile = native.profiles.openDirectory(directory);
  const scope = profile.inspect();
  const profileId = randomUUID();
  const descriptor = { format: 'native-profile-v1', profile_id: profileId, platform: scope.platform,
    environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity,
    host: `ready-${randomBytes(16).toString('hex')}` };
  assert.equal(profile.initializeDescriptor(new TextEncoder().encode(JSON.stringify(descriptor))).kind, 'published');
  let peerPid, peerBirth;
  if (process.platform === 'darwin') {
    const birth = ownBirth(process.pid);
    const socketPath = join(directory, 'agentd-native-v1.sock');
    server = createServer(socket => {
      macServerConversation(socket, profileId, birth).catch(stageReject);
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(socketPath, resolve);
    });
    chmodSync(socketPath, 0o600);
    peerPid = process.pid; peerBirth = birth;
  } else {
    helper = spawn(join(import.meta.dirname, '../dist/ipc-windows-fixture.exe'),
      ['raw-server', mode, profileId, scope.principal, scope.directoryIdentity],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    helperExit = new Promise(resolve => helper.once('close', (code, signal) => resolve({ code, signal })));
    helper.stdout.on('data', chunk => { helperOutput += chunk.toString(); });
    helper.stderr.on('data', chunk => { helperError += chunk.toString(); });
    await within(new Promise((resolve, reject) => {
      const onData = () => {
        if (!helperOutput.includes('PASS raw-server-listening')) return;
        dispose(); resolve();
      };
      const onExit = () => { dispose(); reject(new Error(`raw server exited: ${helperError}`)); };
      const onError = error => { dispose(); reject(error); };
      const dispose = () => {
        helper.stdout.off('data', onData);
        helper.off('exit', onExit);
        helper.off('error', onError);
      };
      helper.stdout.on('data', onData);
      helper.once('exit', onExit);
      helper.once('error', onError);
      onData();
    }), 3000, 'raw Windows server listen deadline');
    peerPid = helper.pid; peerBirth = ownBirth(peerPid);
  }
  const ticket = native.ipc.connect(profile, peerPid, peerBirth, 1000);
  if (mode === 'ready-with-data') {
    client = await within(ticket.promise, 2500, 'native client READY deadline');
    const aheadBytes = native.ipc.snapshotTest().readyAheadBytes;
    assert.ok(aheadBytes > 0 && aheadBytes <= 2,
      'target transport must capture application bytes in the same native read as READY');
    console.log(`PASS native READY read-ahead captured ${aheadBytes} application bytes`);
    const bytes = [];
    while (bytes.length < 2) {
      const data = await within(client.read(2 - bytes.length, 1000).promise, 1500,
        'coalesced READY application read deadline');
      assert.notEqual(data, null, 'coalesced application bytes must precede EOF');
      bytes.push(...data);
    }
    assert.deepEqual(bytes, [17, 23], 'client preserves bytes read ahead with READY');
    console.log('PASS native client admitted only after READY and delivered coalesced application bytes');
  } else {
    let resolved = false;
    await within(ticket.promise.then(() => { resolved = true; }, error => {
      assert.equal(error.code, mode === 'invalid-ready' ? 'peer-unverified' : 'timeout');
    }), 2500, 'native client settlement deadline');
    assert.equal(resolved, false, 'invalid/missing/late READY must not publish a client stream');
  }
  if (process.platform === 'darwin') {
    await within(stage, 2000, 'raw server did not reach client confirmation');
    if (mode === 'delayed-ready') await within((async () => {
      while (!stageMarkers.includes('late-ready-attempted')) await wait(10);
    })(), 2000, 'late READY attempt deadline');
    assert.ok(stageMarkers.includes('raw-client-hello-verified'));
    assert.ok(stageMarkers.includes('raw-client-confirmation-verified'));
    assert.ok(stageMarkers.includes(mode === 'ready-with-data' ?
      'ready-and-application-bytes-submitted-together' : mode === 'invalid-ready' ? 'invalid-ready-sent' :
      mode === 'delayed-ready' ? 'late-ready-attempted' : 'ready-withheld-after-confirmation'));
  } else {
    const result = await within(helperExit, 3000, 'raw Windows server exit deadline');
    assert.deepEqual(result, { code: 0, signal: null }, helperError);
    for (const marker of ['raw-client-hello-verified', 'raw-client-confirmation-verified',
      mode === 'ready-with-data' ? 'ready-and-application-bytes-submitted-together' :
        mode === 'invalid-ready' ? 'invalid-ready-sent' :
        mode === 'delayed-ready' ? 'late-ready-attempted' : 'ready-withheld-after-confirmation']) {
      assert.ok(helperOutput.includes(`PASS ${marker}`), `missing raw server witness: ${marker}; ${helperOutput}`);
    }
  }
  console.log(mode === 'ready-with-data' ?
    'PASS ready-with-data accepted after verified raw client confirmation' :
    `PASS ${mode} rejected after verified raw client confirmation`);
} catch (error) { failure = error;
} finally {
  const cleanup = [];
  if (rawSocket) rawSocket.destroy();
  if (client) try {
    await within(client.close(), 2000, 'native client close deadline');
    await within(client.closed, 2000, 'native client terminal cleanup deadline');
  } catch (error) { cleanup.push(error); }
  if (server) try { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
    catch (error) { cleanup.push(error); }
  if (helper && helper.exitCode === null) {
    helper.kill();
    try { await within(helperExit, 2000, 'raw Windows server cleanup deadline'); }
    catch (error) { cleanup.push(error); }
  }
  if (profile) try { profile.close(); } catch (error) { cleanup.push(error); }
  try { rmSync(directory, { recursive: true, force: true }); } catch (error) { cleanup.push(error); }
  if (cleanup.length) failure = new AggregateError(failure ? [failure, ...cleanup] : cleanup,
    'Raw READY fixture and cleanup both failed');
}
if (failure) throw failure;
