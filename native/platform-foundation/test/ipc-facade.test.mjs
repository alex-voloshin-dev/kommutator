import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, options, server, tick } from './ipc-facade-fixture.mjs';
import { createPrivateIpc, adoptFramingConnection } from '../dist/ipc-core.js';

test('facade passes checked authority and bounds to exact native methods', async () => {
  const f = await fixture();
  assert.equal(f.calls[0][0], 'connect'); assert.equal(f.calls[0][2], 123);
  assert.deepEqual(f.connection.peer.facts, f.raw.facts);
  assert.equal(await f.connection.peer.recheck(options), 'alive');
  f.raw.push('hello'); assert.equal(Buffer.from(await f.connection.read(16, options)).toString(), 'hello');
  await f.connection.write(new Uint8Array([1, 2]), options);
  assert.equal(await f.connection.close(), 'closed'); assert.equal(await f.connection.closed, 'closed');
});
test('facade rejects forged receivers, accessors, unknown keys and malformed identity', async () => {
  const f = await fixture(); let calls = f.calls.length;
  for (const opts of [{ timeoutMs: 0 }, { timeoutMs: 5001 }, { timeoutMs: 1, extra: true }, { timeoutMs: 1, signal: {} }, { get timeoutMs() { throw Error('secret'); } }]) {
    await assert.rejects(f.ipc.connect(f.profile, server, opts), { code: 'invalid-argument' });
  }
  for (const birth of ['pid:1', 'windows-filetime-v1:18446744073709551616', 'windows-filetime-v1:01']) {
    await assert.rejects(f.ipc.connect(f.profile, { ...server, birth }, options), { code: 'invalid-argument' });
  }
  await assert.rejects(f.ipc.connect.call({}, f.profile, server, options), { code: 'invalid-receiver' });
  await assert.rejects(f.connection.read.call({}, 1, options), { code: 'invalid-receiver' });
  assert.equal(f.calls.length, calls); await f.connection.close();
});
test('pre-aborted operation does not dispatch and in-flight abort cancels ticket', async () => {
  const f = await fixture(); const abort = new AbortController(); abort.abort();
  await assert.rejects(f.ipc.connect(f.profile, server, { timeoutMs: 100, signal: abort.signal }), { code: 'cancelled' });
  assert.equal(f.calls.length, 1);
  const ongoing = new AbortController(); const read = f.connection.read(1, { timeoutMs: 100, signal: ongoing.signal });
  ongoing.abort(); await assert.rejects(read, { code: 'cancelled' }); await f.connection.close();
});
test('one pending reader and readiness subscriber, framed adoption excludes public raw access', async () => {
  const f = await fixture(); const first = f.connection.read(1, options);
  await assert.rejects(f.connection.read(1, options), { code: 'resource-limit' });
  assert.throws(() => adoptFramingConnection(f.connection, () => {}), { code: 'resource-limit' });
  f.raw.push('x'); await first;
  const off = f.connection.onReadable(() => {});
  assert.throws(() => f.connection.onReadable(() => {}), { code: 'resource-limit' }); off();
  adoptFramingConnection(f.connection, access => { assert.equal('facts' in access, false); assert.equal('adoptFraming' in access, false); });
  await assert.rejects(f.connection.write(new Uint8Array([1]), options), { code: 'resource-limit' });
  assert.throws(() => adoptFramingConnection(f.connection, () => {}), { code: 'resource-limit' }); await f.connection.close();
});
test('callback exceptions are contained and close affected connection', async () => {
  const f = await fixture(); f.connection.onReadable(() => { throw Error('secret'); });
  f.raw.push('x'); assert.equal(await f.connection.closed, 'io-unavailable');
});
test('listen options and accept concurrency remain bounded', async () => {
  const f = await fixture();
  await assert.rejects(f.ipc.listen(f.profile, {}, { timeoutMs: 10 }), { code: 'invalid-argument' });
  const listener = await f.ipc.listen(f.profile, {}, { timeoutMs: 20, admissionTimeoutMs: 30 });
  const a = listener.accept(options); await assert.rejects(listener.accept(options), { code: 'resource-limit' });
  const connection = await a; await connection.close(); await listener.close();
});

test('abort after resource completion closes unpublished connection instead of leaking it', async () => {
  const f = await fixture(); const controller = new AbortController();
  const ipc = createPrivateIpc({
    listen: f.binding.listen,
    connect() { controller.abort(); return { promise: Promise.resolve(f.raw), cancel() {} }; },
  });
  await assert.rejects(ipc.connect(f.profile, server, { timeoutMs: 100, signal: controller.signal }), { code: 'cancelled' });
  assert.equal(f.raw.state, 'closed');
});
test('AbortSignal intrinsic brand and accessors cannot be spoofed by own overrides', async () => {
  const f = await fixture(); const controller = new AbortController(); let touched = false;
  Object.defineProperty(controller.signal, 'aborted', { get() { touched = true; throw Error('secret'); } });
  Object.defineProperty(controller.signal, 'addEventListener', { value() { touched = true; throw Error('secret'); } });
  const read = f.connection.read(1, { timeoutMs: 100, signal: controller.signal }); controller.abort();
  await assert.rejects(read, { code: 'cancelled' }); assert.equal(touched, false);
  await assert.rejects(f.connection.read(1, { timeoutMs: 100, signal: Object.create(AbortSignal.prototype) }), { code: 'invalid-argument' });
  await f.connection.close();
});
