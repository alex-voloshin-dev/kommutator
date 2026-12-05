import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, options, tick, FakeConnection } from './ipc-facade-fixture.mjs';
import { createFramedConnection } from '../dist/ipc-framing.js';
const frame = value => JSON.stringify(value) + '\n';
const req = (id = 1, params) => ({ jsonrpc: '2.0', id, method: 'test', ...(params === undefined ? {} : { params }) });
async function setup() { const f = await fixture(); return { ...f, framed: createFramedConnection(f.connection) }; }
async function clean(f) { await f.framed.close(); await tick(); assert.deepEqual(f.raw.credits, { in: 0, out: 0 }); }

test('split UTF-8 and newline produce one admitted request; native credits drain', async () => {
  const f = await setup(); const data = Buffer.from(frame(req(1, 'Здравствуйте 🌟')));
  const next = f.framed.next(options);
  for (const byte of data) { f.raw.push(new Uint8Array([byte])); await tick(); }
  assert.deepEqual(await next, req(1, 'Здравствуйте 🌟')); assert.equal(f.raw.claims, 1); await clean(f);
});
test('whole frame writer preserves newline and rejects competing facade writer', async () => {
  const f = await setup(); const large = req(1, 'x'.repeat(40000));
  const first = f.framed.send(large, options);
  await assert.rejects(f.framed.send(req(2), options), { code: 'resource-limit' }); await first;
  assert.equal(Buffer.concat(f.raw.writes).toString(), frame(large));
  assert.ok(f.raw.delays.every((n, i, all) => i === 0 || n <= all[i - 1])); await clean(f);
});
test('later-chunk refusal closes stream before a later frame can append', async () => {
  const f = await setup(); f.raw.failWrite = 2;
  await assert.rejects(f.framed.send(req(1, 'x'.repeat(40000)), options), { code: 'resource-limit' });
  assert.equal(f.raw.state, 'closed'); const count = f.raw.writes.length;
  await assert.rejects(f.framed.send(req(2), options), { code: 'closed' }); assert.equal(f.raw.writes.length, count); await clean(f);
});
test('matching response settles request, unknown and duplicate IDs cannot settle another', async () => {
  const f = await setup(); const result = f.framed.request(req(7), options);
  await tick(); f.raw.push(frame({ jsonrpc: '2.0', id: 99, result: 'wrong' }) + frame({ jsonrpc: '2.0', id: 7, result: 'right' }));
  assert.deepEqual(await result, { jsonrpc: '2.0', id: 7, result: 'right' });
  f.raw.push(frame({ jsonrpc: '2.0', id: 7, result: 'duplicate' })); await tick(); await clean(f);
});
test('EOF drains response before closure, discards queued/new inbound requests', async () => {
  const f = await setup(); const result = f.framed.request(req(7), options); await tick();
  f.raw.push(frame(req(2)) + frame({ jsonrpc: '2.0', id: 7, result: 'complete' })); f.raw.eof();
  assert.deepEqual(await result, { jsonrpc: '2.0', id: 7, result: 'complete' });
  assert.equal(await f.connection.closed, 'eof'); assert.equal(f.raw.claims, 0);
  await assert.rejects(f.framed.next(options), { code: 'closed' }); await clean(f);
});
test('preceding valid response settles before trailing truncated frame', async () => {
  const f = await setup(); const result = f.framed.request(req(7), options); await tick();
  f.raw.push(frame({ jsonrpc: '2.0', id: 7, result: true }) + '{"jsonrpc"'); f.raw.eof();
  assert.equal((await result).result, true); assert.equal(await f.connection.closed, 'truncated-frame'); await clean(f);
});
test('authority hard close suppresses a queued response even when EOF was pending', async () => {
  const f = await setup(); const result = f.framed.request(req(7), options); const rejection = assert.rejects(result);
  await tick(); f.raw.push(frame({ jsonrpc: '2.0', id: 7, result: true })); f.raw.eof(); f.raw.fail('profile-closed');
  await rejection; await clean(f);
});
test('malformed and invalid UTF8 frames close connection without admission', async () => {
  for (const bytes of [Buffer.from('{bad}\n'), Buffer.from([0xc3, 0x28, 10]), Buffer.from(frame({ jsonrpc: '2.0', id: 1, result: true, error: { code: 1, message: 'bad' } }))]) {
    const f = await setup(); f.raw.push(bytes); assert.equal(await f.connection.closed, 'invalid-argument'); assert.equal(f.raw.claims, 0); await clean(f);
  }
});
test('paused consumer reaches bounded queue and closes without leaked credits', async () => {
  const f = await setup(); f.raw.push(Array.from({ length: 100 }, (_, i) => frame(req(i))).join(''));
  await tick(); await tick(); assert.equal(f.raw.claims, 0); assert.ok(f.raw.credits.in > 0); await clean(f);
});
test('pre-submit serialization rejects getters, cycles and oversized input without taint', async () => {
  const f = await setup(); const cycle = {}; cycle.self = cycle;
  for (const input of [req(1, cycle), req(2, { get x() { throw Error('secret'); } }), req(3, 'x'.repeat(1048577))]) await assert.rejects(f.framed.send(input, options));
  assert.equal(f.raw.state, 'open'); assert.equal(f.raw.writes.length, 0); await f.framed.send(req(4), options); await clean(f);
});
test('request timeout removes exact pending ID and no resend occurs', async () => {
  const f = await setup(); await assert.rejects(f.framed.request(req(1), { timeoutMs: 20 }), { code: 'timeout' });
  const count = f.raw.writes.length; f.raw.push(frame({ jsonrpc: '2.0', id: 1, result: 'late' })); await tick();
  assert.equal(f.raw.writes.length, count); await clean(f);
});

test('exact 1 MiB frame plus newline succeeds in both directions; one byte more closes', async () => {
  const f = await setup(); const overhead = Buffer.byteLength(JSON.stringify(req(1, '')));
  const value = req(1, 'x'.repeat(1048576 - overhead));
  await f.framed.send(value, { timeoutMs: 5000 });
  assert.equal(Buffer.concat(f.raw.writes).byteLength, 1048577);
  assert.equal(f.raw.peak.out, 2097152);
  const next = f.framed.next({ timeoutMs: 5000 }); const bytes = Buffer.from(frame(value));
  for (let i = 0; i < bytes.length; i += 16384) { f.raw.push(bytes.subarray(i, i + 16384)); await tick(); }
  assert.deepEqual(await next, value); await clean(f);
  const bad = await setup();
  for (let i = 0; i < 65; i++) { bad.raw.push(Buffer.alloc(16384, 120)); await tick(); }
  assert.equal(await bad.connection.closed, 'resource-limit'); await clean(bad);
});
test('frame deadline cannot refresh between chunks or after a delayed completion', async () => {
  const f = await setup(); const acquire = f.raw.acquireWriter.bind(f.raw);
  f.raw.acquireWriter = (...args) => {
    const owner = acquire(...args); const write = owner.write;
    owner.write = (...input) => { const result = write(...input); return { promise: result.promise.then(() => new Promise(resolve => setTimeout(resolve, 30))), cancel() {} }; };
    return owner;
  };
  await assert.rejects(f.framed.send(req(1, 'x'.repeat(40000)), { timeoutMs: 15 }), { code: 'timeout' });
  assert.equal(f.raw.writeCalls, 1); assert.equal(f.raw.state, 'closed'); await clean(f);
});
test('abort between chunks closes before any later frame submission', async () => {
  const f = await setup(); const controller = new AbortController(); const acquire = f.raw.acquireWriter.bind(f.raw);
  f.raw.acquireWriter = (...args) => {
    const owner = acquire(...args); const write = owner.write;
    owner.write = (...input) => { const ticket = write(...input); controller.abort(); return ticket; };
    return owner;
  };
  await assert.rejects(f.framed.send(req(1, 'x'.repeat(40000)), { timeoutMs: 1000, signal: controller.signal }), { code: 'cancelled' });
  assert.equal(f.raw.writeCalls, 1); assert.equal(f.raw.state, 'closed'); await clean(f);
});
test('response from EOF survives incomplete outgoing frame observation', async () => {
  const f = await setup(); const acquire = f.raw.acquireWriter.bind(f.raw);
  f.raw.acquireWriter = (...args) => {
    const owner = acquire(...args); const write = owner.write;
    owner.write = (...input) => {
      const ticket = write(...input);
      if (f.raw.writeCalls === 1) { f.raw.push(frame({ jsonrpc: '2.0', id: 1, result: 'reply' })); f.raw.eof(); }
      return ticket;
    };
    return owner;
  };
  assert.equal((await f.framed.request(req(1, 'x'.repeat(40000)), options)).result, 'reply');
  assert.equal(await f.connection.closed, 'eof'); await clean(f);
});
test('64 process-wide pending IDs refuse the 65th before submission and release on close', async () => {
  const f = await setup(); const pending = [];
  for (let i = 0; i < 64; i++) { pending.push(f.framed.request(req(i), { timeoutMs: 5000 }).catch(error => error.code)); await tick(); }
  const writes = f.raw.writeCalls;
  await assert.rejects(f.framed.request(req(65), options), { code: 'resource-limit' }); assert.equal(f.raw.writeCalls, writes);
  await clean(f); assert.ok((await Promise.all(pending)).every(code => code === 'closed'));
  const next = await setup(); const result = next.framed.request(req(1), options); await tick();
  next.raw.push(frame({ jsonrpc: '2.0', id: 1, result: true })); assert.equal((await result).result, true); await clean(next);
});
test('global frame backpressure wakes another connection when capacity frees', async () => {
  const all = await Promise.all(Array.from({ length: 5 }, setup));
  for (const f of all) f.raw.push(Array.from({ length: 16 }, (_, i) => frame(req(i))).join(''));
  await tick(); await tick();
  assert.equal(all[4].raw.credits.in, 0);
  assert.equal((await all[0].framed.next(options)).id, 0); await tick(); await tick();
  assert.ok(all[4].raw.credits.in > 0);
  for (const f of all) await clean(f);
});
test('JSON complexity limits are checked at and above depth and node boundaries', async () => {
  const nested = count => { let value = null; for (let i = 0; i < count; i++) value = [value]; return value; };
  const f = await setup();
  // Envelope is container depth 1; 63 array levels reach container depth 64.
  await f.framed.send(req(1, nested(63)), options);
  await assert.rejects(f.framed.send(req(1, nested(64)), options), { code: 'resource-limit' });
  await f.framed.send(req(2, Array(65527).fill(null)), { timeoutMs: 5000 });
  await assert.rejects(f.framed.send(req(2, Array(65528).fill(null)), { timeoutMs: 5000 }), { code: 'resource-limit' });
  await clean(f);
  for (const value of [req(1, nested(64)), req(1, Array(65528).fill(null))]) {
    const bad = await setup(); const bytes = Buffer.from(frame(value));
    for (let i = 0; i < bytes.length; i += 16384) { bad.raw.push(bytes.subarray(i, i + 16384)); await tick(); }
    assert.equal(await bad.connection.closed, 'resource-limit'); await clean(bad);
  }
});

test('idle framing does not start a background timed read before readiness', async () => {
  const f = await setup(); await tick(); assert.equal(f.raw.pendingRead, undefined); await clean(f);
});
test('EOF cannot overtake a successful read already awaiting its JS continuation', async () => {
  const f = await setup(); const original = f.raw.read.bind(f.raw); let resume;
  const gate = new Promise(resolve => { resume = resolve; }); let once = true;
  f.raw.read = (...args) => {
    const ticket = original(...args);
    if (!once) return ticket; once = false;
    return { promise: ticket.promise.then(async bytes => { await gate; return bytes; }), cancel: ticket.cancel };
  };
  const result = f.framed.request(req(1), options); await tick();
  f.raw.push(frame({ jsonrpc: '2.0', id: 1, result: 'ordered' })); await tick();
  f.raw.eof(); await tick(); assert.deepEqual(f.raw.acks, []);
  resume(); assert.equal((await result).result, 'ordered'); assert.equal(await f.connection.closed, 'eof'); await clean(f);
});
test('temporary serializer capacity refusal has no submission or credit leak', async () => {
  const f = await setup(); f.raw.reserveBytes('out', 1);
  await assert.rejects(f.framed.send(req(1), options), { code: 'resource-limit' });
  assert.equal(f.raw.state, 'open'); assert.equal(f.raw.writes.length, 0); assert.equal(f.raw.credits.out, 1);
  f.raw.releaseBytes('out', 1); await f.framed.send(req(2), options); await clean(f);
});

test('native process byte ledger refuses staging before allocation and recovers after release', async () => {
  const owners = Array.from({ length: 16 }, () => new FakeConnection());
  for (const raw of owners) raw.reserveBytes('out', 2097152);
  const f = await setup();
  await assert.rejects(f.framed.send(req(1), options), { code: 'resource-limit' });
  assert.equal(f.raw.writes.length, 0); assert.deepEqual(f.raw.credits, { in: 0, out: 0 });
  for (const raw of owners) raw.releaseBytes('out', 2097152);
  await f.framed.send(req(2), options); await clean(f);
});
test('many tiny frames yield without exceeding sixteen admissions per drain', async () => {
  const f = await setup(); f.raw.push(Array.from({ length: 100 }, (_, i) => frame(req(i))).join(''));
  for (let i = 0; i < 100; i++) assert.equal((await f.framed.next(options)).id, i);
  assert.equal(f.raw.claims, 100); await clean(f);
});
