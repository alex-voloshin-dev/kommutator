import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { makePrivateTestDirectory } from './ipc-test-directory.mjs';
const native = createRequire(import.meta.url)('../dist/foundation-test.node');
const mode = process.argv[2];
const profiles = [], listeners = [], peers = [];
const directory = makePrivateTestDirectory(join(homedir(), '.kipc-review-'));
console.log(`FIXTURE ${JSON.stringify({ directory })}`);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, label, failureEvidence, onSample) {
  for (let i = 0; i < 400; ++i) {
    const snapshot = native.ipc.snapshotTest();
    onSample?.(snapshot);
    if (predicate(snapshot)) { console.log(`REACHED ${label}`); return; }
    await wait(5);
  }
  const evidence = failureEvidence?.();
  throw new Error(`Missing positive witness: ${label}${evidence ? `; ${JSON.stringify(evidence)}` : ''}`);
}
function profile() {
  const path = makePrivateTestDirectory(join(directory, 'p-'));
  const raw = native.profiles.openDirectory(path), scope = raw.inspect();
  raw.initializeDescriptor(new TextEncoder().encode(JSON.stringify({ format: 'native-profile-v1', profile_id: randomUUID(),
    platform: scope.platform, environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity,
    host: `review-${randomBytes(16).toString('hex')}` })));
  const lease = raw.tryAcquire('daemon').lease; const value = { raw, lease }; profiles.push(value); return value;
}
const witness = native.openProcess(process.pid); const birth = witness.snapshot().birth; witness.close();
async function listener(p, admission = 2000) {
  const value = await native.ipc.listen(p.raw, p.lease, 2000, admission).promise; listeners.push(value); return value;
}
async function pair(p, l) {
  const accepting = l.accept(2000).promise;
  const client = await native.ipc.connect(p.raw, process.pid, birth, 2000).promise;
  const server = await accepting; peers.push(client, server); return { client, server };
}
const hold = (name, enabled) => native.ipc.controlTest(name, enabled ? 2 : 1);
let failed = false;
try {
  const p = profile(), l = await listener(p);
  if (mode === 'auth-credit' || mode === 'admission-expiry') {
    const all = [{ p, l }];
    if (mode === 'auth-credit') for (let i = 1; i < 4; ++i) { const p = profile(); all.push({ p, l: await listener(p) }); }
    hold('delivery', true);
    const tickets = [];
    const submittedAt = performance.now();
    const ticketStates = [];
    const transitions = [];
    let lastTransition = '';
    const admissionSample = mode === 'admission-expiry' ? snapshot => {
      const state = [snapshot.unpublished, snapshot.authentication, snapshot.completed, snapshot.registry];
      const signature = state.join('/');
      if (signature !== lastTransition && transitions.length < 12) {
        transitions.push({ elapsedMs: Math.round(performance.now() - submittedAt),
          unpublished: state[0], authentication: state[1], completed: state[2], registry: state[3] });
      }
      lastTransition = signature;
    } : undefined;
    const admissionEvidence = mode === 'admission-expiry' ? () => {
      const snapshot = native.ipc.snapshotTest();
      return { elapsedMs: Math.round(performance.now() - submittedAt),
        snapshot: { unpublished: snapshot.unpublished, authentication: snapshot.authentication,
          connectionCredits: snapshot.connectionCredits, registry: snapshot.registry,
          completed: snapshot.completed, controlCredits: snapshot.controlCredits,
          workerWaiting: snapshot.workerWaiting, reached: snapshot.reached },
        tickets: ticketStates.map(state => ({ ...state })), transitions };
    } : undefined;
    const awaitAdmissionWitness = async (predicate, label) => {
      try { await until(predicate, label, admissionEvidence, admissionSample); }
      catch (error) {
        if (!admissionEvidence) throw error;
        const releasedAtMs = Math.round(performance.now() - submittedAt);
        let settled = 'diagnostic-error';
        try {
          hold('delivery', false);
          let timer;
          try {
            const results = await Promise.race([
              Promise.allSettled(tickets.map(ticket => ticket.promise)),
              new Promise(resolve => { timer = setTimeout(() => resolve(null), 1000); }),
            ]);
            settled = results ? results.map((result, index) => ({
              kind: result.status,
              code: result.status === 'rejected' ? ticketStates[index]?.code ?? 'other' : undefined,
            })) : 'settlement-timeout';
          } finally { clearTimeout(timer); }
        } catch { settled = 'diagnostic-error'; }
        error.message += `; released=${JSON.stringify({ atMs: releasedAtMs,
          settledAtMs: Math.round(performance.now() - submittedAt), settled })}`;
        throw error;
      }
    };
    for (const { p, l } of all) {
      const pairTickets = [l.accept(2000), native.ipc.connect(p.raw, process.pid, birth,
        mode === 'admission-expiry' ? 1000 : 2000)];
      tickets.push(...pairTickets);
      for (const ticket of pairTickets) {
        ticket.promise.catch(() => {});
        if (admissionEvidence) {
          const state = { kind: 'pending' };
          ticketStates.push(state);
          ticket.promise.then(() => { state.kind = 'fulfilled'; }, error => {
            state.kind = 'rejected';
            state.code = typeof error?.code === 'string' && /^[a-z][a-z-]{0,31}$/.test(error.code) ?
              error.code : 'other';
          });
        }
      }
      await awaitAdmissionWitness(s => s.unpublished === tickets.length, 'pair-ready-unpublished');
    }
    await awaitAdmissionWitness(s => s.unpublished === all.length * 2, 'native-ready-unpublished');
    if (mode === 'auth-credit') {
      assert.equal(native.ipc.snapshotTest().authentication, 8);
      assert.throws(() => native.ipc.connect(p.raw, process.pid, birth, 1000), { code: 'resource-limit' });
    } else await wait(1100);
    hold('delivery', false);
    const results = await Promise.allSettled(tickets.map(t => t.promise));
    for (const r of results) if (r.status === 'fulfilled') peers.push(r.value);
    if (mode === 'admission-expiry') assert.equal(results[1].status, 'rejected');
  } else if (mode === 'slot-ownership') {
    for (let i = 1; i < 8; ++i) { const p = profile(); await listener(p); }
    hold('delivery', true);
    for (const value of listeners) await value.close();
    await until(s => s.reapedListeners === 8, 'eight-reaped-registry-listeners');
    const extra = profile();
    assert.throws(() => native.ipc.listen(extra.raw, extra.lease, 1000, 1000), { code: 'resource-limit' });
    hold('delivery', false);
    await until(s => s.listeners === 0, 'listener-registry-released');
    await listener(extra); console.log('REACHED listener-readmitted');
  } else if (mode === 'control-capacity') {
    for (let i = 0; i < 5; ++i) await pair(p, l);
    await until(s => s.controlCredits === 0, 'control-credit-baseline');
    hold('workers', true);
    const tickets = peers.slice(0, 2).map(c => c.recheck(150));
    for (const t of tickets) t.promise.catch(() => {});
    await until(s => s.workerWaiting === 2, 'two-control-workers-held');
    for (const c of peers.slice(2, 8)) { const t = c.recheck(150); t.promise.catch(() => {}); tickets.push(t); }
    await until(s => s.controlCredits === 8, 'eight-control-jobs-owned');
    assert.throws(() => peers[8].recheck(1000), { code: 'resource-limit' });
    const before = native.ipc.snapshotTest().workerEntries;
    for (const t of tickets.slice(0, 4)) t.cancel();
    await wait(200); hold('workers', false);
    assert.ok((await Promise.allSettled(tickets.map(t => t.promise))).every(r => r.status === 'rejected'));
    await until(s => s.controlCredits === 0, 'queued-control-credit-recovery');
    assert.equal(native.ipc.snapshotTest().workerEntries, before);
    assert.equal(await peers[8].recheck(1000).promise, 'alive');
  } else if (mode === 'byte-ledger') {
    for (let i = 0; i < 9; ++i) await pair(p, l);
    await until(s => s.bytes === 0, 'no-retained-native-bytes');
    const amount = 2 * 1024 * 1024;
    for (let i = 0; i < 16; ++i) peers[i].reserveBytes('in', amount);
    assert.equal(native.ipc.snapshotTest().bytes, 32 * 1024 * 1024);
    assert.throws(() => peers[0].reserveBytes('in', 1), { code: 'resource-limit' });
    assert.throws(() => peers[16].reserveBytes('out', 1), { code: 'resource-limit' });
    peers[0].releaseBytes('in', amount); peers[16].reserveBytes('out', amount);
    for (let i = 1; i < 16; ++i) peers[i].releaseBytes('in', amount);
    peers[16].releaseBytes('out', amount);
    assert.equal(native.ipc.snapshotTest().bytes, 0);
    console.log('REACHED directional-global-byte-credit-recovery');
  } else if (mode === 'completion-capacity') {
    for (let i = 0; i < 25; ++i) await pair(p, l);
    await until(s => s.dataCredits === 0, 'data-credit-baseline');
    hold('delivery', true);
    const tickets = peers.slice(0, 48).map(c => c.write(new Uint8Array([1]), 2000));
    for (const t of tickets) t.promise.catch(() => {});
    await until(s => s.completed === 48, 'full-data-completion-ring');
    assert.throws(() => peers[48].write(new Uint8Array([1]), 1000), { code: 'resource-limit' });
    for (const t of tickets) t.cancel();
    hold('delivery', false);
    const results = await Promise.allSettled(tickets.map(t => t.promise));
    assert.ok(results.every(r => r.status === 'rejected'));
    await until(s => s.dataCredits === 0, 'data-credit-recovery');
    await peers[48].write(new Uint8Array([1]), 1000).promise;
    console.log('REACHED live-write-after-ring-recovery');
  } else if (mode === 'connection-capacity') {
    for (let i = 0; i < 128; ++i) await pair(p, l);
    await until(s => s.registry === 256, 'full-256-connection-registry');
    hold('delivery', true);
    for (const value of peers) await value.close();
    await until(s => s.reaped === 256, 'full-256-reaped-registry');
    assert.throws(() => native.ipc.connect(p.raw, process.pid, birth, 1000), { code: 'resource-limit' });
    hold('delivery', false);
    await until(s => s.registry < 256, 'connection-registry-released');
    await pair(p, l); console.log('REACHED connection-readmitted');
  } else {
    const { client, server } = await pair(p, l);
    if (mode === 'queued-profile-invalidation') {
      let readable = 0, eof = 0, terminals = 0;
      client.setReadable(() => { ++readable; });
      client.onEof(() => { ++eof; });
      for (const value of [client, server, l]) value.closed.then(() => { ++terminals; });
      // Pair promises settle before the reactor releases their authentication credits.
      await until(s => s.dataCredits === 0 && s.authentication === 0 && s.completed === 0,
        'settled-data-credit-baseline', () => {
          const s = native.ipc.snapshotTest();
          return { dataCredits: s.dataCredits, authentication: s.authentication, completed: s.completed };
        });
      assert.equal(native.ipc.snapshotTest().dataCredits, 0, 'no read or write operation before payload');
      assert.equal(client.claimRequest(), true);
      hold('delivery', true);
      const written = server.write(new Uint8Array(1024).fill(65), 5000);
      written.promise.catch(() => {});
      await until(s => s.completed > 0 && s.ready > 0 && s.dataCredits > 0 && s.bytes >= 1024,
        'queued-unread-byte-and-completion-credit');
      const before = native.ipc.snapshotTest();
      assert.ok(before.connectionCredits >= 2 && before.registry >= 2);
      assert.equal(readable, 0, 'held delivery cannot consume unread data');
      console.log('REACHED queued unread bytes and held bounded write completion');
      hold('reactor', true);
      await until(s => (s.reached & 4) !== 0, 'reactor-paused-before-invalidation');
      const paused = native.ipc.snapshotTest();
      p.raw.close();
      assert.equal(client.claimRequest(), false, 'closed profile prevents new admission before reactor work');
      assert.throws(() => client.read(1, 1000), { code: 'closed' });
      assert.throws(() => client.write(new Uint8Array([1]), 1000), { code: 'closed' });
      await wait(20);
      const stillHeld = native.ipc.snapshotTest();
      assert.equal(terminals, 0, 'terminal notification waits for reactor to observe invalidation');
      assert.equal(stillHeld.reaped, paused.reaped, 'no reaping while reactor is held');
      assert.equal(stillHeld.connectionCredits, paused.connectionCredits,
        'native connection credits remain owned until actual reaping');
      assert.equal(stillHeld.dataCredits, paused.dataCredits,
        'write completion credit remains owned while delivery and reaping are held');
      assert.equal(stillHeld.bytes, paused.bytes, 'bounded byte reservation remains charged');
      assert.equal(stillHeld.registry, paused.registry, 'queued unread peer stays registered until reaping');
      hold('reactor', false);
      await until(s => s.reaped >= 2, 'native-peer-reaped-before-JS-delivery');
      const reaped = native.ipc.snapshotTest();
      assert.equal(reaped.dataCredits, paused.dataCredits,
        'logical close and native reaping cannot silently drop an undelivered completion');
      hold('delivery', false);
      await assert.rejects(written.promise, { code: 'profile-closed' });
      assert.equal(await client.closed, 'profile-closed');
      assert.equal(await server.closed, 'profile-closed');
      assert.equal(await l.closed, 'profile-closed');
      await until(s => s.connectionCredits === 0 && s.registry === 0 && s.dataCredits === 0 && s.bytes === 0,
        'native-credits-released-after-terminal-reap');
      assert.equal(terminals, 3);
      assert.equal(readable, 0, 'queued readability cannot become a stale data callback after hard close');
      assert.equal(eof, 0, 'hard profile invalidation is not orderly EOF');
      assert.equal(client.claimRequest(), false);
      console.log('REACHED queued-unread-profile-terminal-and-reap');
    } else if (mode === 'recheck-owned-timeout' || mode === 'recheck-owned-cancel') {
      await until(s => s.controlCredits === 0, 'recheck-control-baseline');
      hold('recheck-result', true);
      const first = client.recheck(mode === 'recheck-owned-timeout' ? 250 : 1500);
      first.promise.catch(() => {});
      await until(s => s.reached & 32, 'recheck-backend-entered-and-held');
      if (mode === 'recheck-owned-cancel') first.cancel();
      await assert.rejects(first.promise, { code: mode === 'recheck-owned-timeout' ? 'timeout' : 'cancelled' });
      console.log('REACHED recheck-logical-result-before-worker-completion');
      assert.throws(() => { const second = client.recheck(1000); second.promise.catch(() => {}); }, { code: 'resource-limit' });
      hold('recheck-result', false);
      await until(s => s.controlCredits === 0, 'late-recheck-worker-completed');
      let next;
      await until(() => {
        try { next = client.recheck(1000); return true; }
        catch (error) { if (error.code === 'resource-limit') return false; throw error; }
      }, 'recheck-readmission-available');
      assert.equal(await next.promise, 'alive');
      console.log('REACHED recheck-readmitted-after-both-owners-released');
    } else if (mode === 'recheck-retirement') {
      hold('recheck-close', true);
      assert.throws(() => client.recheck(1000), { code: 'closed' });
      assert.ok(native.ipc.snapshotTest().reached & 16);
    } else if (mode === 'completion-cancel' || mode === 'completion-expiry') {
      hold('delivery', true); const ticket = client.write(new Uint8Array([1]), 150); ticket.promise.catch(() => {});
      await until(s => s.completed > 0, 'native-write-complete');
      if (mode === 'completion-cancel') ticket.cancel(); else await wait(200);
      hold('delivery', false); await assert.rejects(ticket.promise, { code: mode === 'completion-cancel' ? 'cancelled' : 'timeout' });
    } else if (mode === 'readiness-invalidation') {
      let called = 0; server.setReadable(() => { ++called; });
      hold('delivery', true); const written = client.write(new Uint8Array([1]), 1000).promise; written.catch(() => {});
      await until(s => s.ready > 0, 'queued-readiness');
      hold('reactor', true); await until(s => s.reached & 4, 'reactor-paused');
      p.lease.close(); hold('delivery', false); await wait(20);
      assert.equal(called, 0); hold('reactor', false); await Promise.allSettled([written]);
    } else if (mode === 'eof-closure') {
      hold('eof', true); await server.close();
      await until(s => s.reached & 8, 'eof-transition-paused');
      await client.close(); hold('eof', false); await wait(20);
      assert.equal(client.state, 'closed');
    } else if (mode === 'worker-expiry' || mode === 'worker-cancel') {
      hold('workers', true); const first = client.recheck(150), second = server.recheck(150);
      first.promise.catch(() => {}); second.promise.catch(() => {});
      await until(s => s.workerWaiting === 2, 'both-workers-paused');
      const before = native.ipc.snapshotTest().workerEntries;
      if (mode === 'worker-cancel') { first.cancel(); second.cancel(); } else await wait(200);
      hold('workers', false);
      await Promise.allSettled([first.promise, second.promise]);
      await until(s => s.workerWaiting === 0, 'workers-resumed');
      assert.equal(native.ipc.snapshotTest().workerEntries, before);
      assert.equal(await client.recheck(1000).promise, 'alive');
      assert.ok(native.ipc.snapshotTest().workerEntries > before);
    } else throw new Error('Unknown mode');
  }
  console.log(`PASS ${mode}`);
} catch (error) { failed = true; console.error(error); }
finally {
  if (listeners.length) native.ipc.controlTest('reset', 1);
  const resources = [...peers, ...listeners];
  await Promise.all(resources.map(value => value.close()));
  await Promise.all(resources.map(value => value.closed));
  const cleanupDeadline = performance.now() + 3000;
  let pending = resources;
  while (pending.length) {
    const observed = await Promise.all(pending.map(value => value.close()));
    pending = pending.filter((_, index) => observed[index] !== 'closed');
    if (!pending.length) break;
    assert.ok(performance.now() < cleanupDeadline, 'Native cleanup retained fixture ownership');
    await wait(5);
  }
  for (const value of profiles) { value.lease.close(); value.raw.close(); }
  rmSync(directory, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
