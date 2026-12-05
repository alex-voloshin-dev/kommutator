import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const entry = new URL('./server.mjs', import.meta.url);

function client(t) {
  const child = spawn(process.execPath, [fileURLToPath(entry)], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  const responses = [];
  const waiters = [];
  let stderr = '';
  child.stderr.on('data', value => { stderr += value; });
  lines.on('line', line => {
    const value = JSON.parse(line);
    if (waiters.length) waiters.shift()(value); else responses.push(value);
  });
  const exit = once(child, 'exit');
  let nextId = 1;
  t.after(async () => { if (child.exitCode === null) child.kill(); await exit; lines.close(); });
  return {
    child, exit, stderr: () => stderr,
    next: () => responses.length ? Promise.resolve(responses.shift()) : new Promise(resolve => waiters.push(resolve)),
    raw: value => child.stdin.write(value),
    notify: method => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`),
    async request(method, params = {}, id = nextId++) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      return responses.length ? responses.shift() : new Promise(resolve => waiters.push(resolve));
    },
    async initialize(version = '2025-06-18') {
      const response = await this.request('initialize', {
        protocolVersion: version, capabilities: {}, clientInfo: { name: 'synthetic-only', version: '0' },
      });
      this.notify('notifications/initialized');
      return response;
    },
    async probe(meta, args = {}) {
      const response = await this.request('tools/call', { name: 'probe_identity', arguments: args, _meta: meta });
      if (response.error) return response;
      return JSON.parse(response.result.content[0].text);
    },
  };
}

test('initialize, list and absent metadata remain diagnostic only', { timeout: 5000 }, async t => {
  const c = client(t);
  assert.equal((await c.request('tools/list')).error.code, -32000);
  assert.equal((await c.initialize()).result.protocolVersion, '2025-06-18');
  const tools = (await c.request('tools/list')).result.tools;
  assert.deepEqual(tools.map(x => x.name), ['probe_identity']);
  assert.equal(tools[0].annotations.openWorldHint, false);
  const result = await c.probe(undefined);
  assert.equal(result.authority_established, false);
  assert.equal(result.metadata_object, false);
  assert.deepEqual(result.metadata.sessionId, { present: false });
  assert.equal(result.platform, process.platform);
  assert.equal(result.node_version, process.version);
});

test('same-process A B A fingerprints, nested conflicts, no raw values or unknown fields', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  const a = await c.probe({ sessionId: 'synthetic-A', threadId: 'synthetic-A', secret_field: 'do-not-echo',
    'x-codex-turn-metadata': { session_id: 'synthetic-A', thread_id: 'synthetic-A' } });
  const b = await c.probe({ sessionId: 'synthetic-B', threadId: 'synthetic-B' });
  const again = await c.probe({ sessionId: 'synthetic-A', threadId: 'synthetic-A',
    'x-codex-turn-metadata': { session_id: 'synthetic-B', thread_id: 'synthetic-A' } });
  assert.equal(a.probe_instance, b.probe_instance);
  assert.equal(a.metadata.sessionId.fingerprint, again.metadata.sessionId.fingerprint);
  assert.notEqual(a.metadata.sessionId.fingerprint, b.metadata.sessionId.fingerprint);
  assert.equal(a.comparisons.nested_session_matches_top, true);
  assert.equal(again.comparisons.nested_session_matches_top, false);
  assert.equal(again.call_ordinal, 3);
  const rendered = JSON.stringify([a,b,again])+c.stderr();
  for (const excluded of ['synthetic-A','synthetic-B','secret_field','do-not-echo']) assert.equal(rendered.includes(excluded), false);
});

test('new processes do not expose correlatable ID fingerprints', { timeout: 5000 }, async t => {
  const a = client(t); const b = client(t); await a.initialize(); await b.initialize();
  const first = await a.probe({ sessionId: 'synthetic-value' });
  const second = await b.probe({ sessionId: 'synthetic-value' });
  assert.notEqual(first.probe_instance, second.probe_instance);
  assert.notEqual(first.metadata.sessionId.fingerprint, second.metadata.sessionId.fingerprint);
});

test('arguments cannot supply identity; invalid/missing/nested fields are bounded', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  assert.equal((await c.probe({}, { sessionId: 'argument-identity' })).error.code, -32602);
  const result = await c.probe({ sessionId: 'x'.repeat(201), threadId: 42, conversationId: null,
    conversation_id: [], 'x-codex-turn-metadata': 'do-not-echo' });
  assert.equal(result.metadata.sessionId.eligible, false);
  assert.equal(result.metadata.sessionId.fingerprint, undefined);
  assert.equal(result.metadata.threadId.type, 'number');
  assert.equal(result.metadata.conversationId.type, 'null');
  assert.equal(result.metadata.conversation_id.type, 'array');
  assert.equal(result.metadata.codex_nested.object, false);
  assert.equal(JSON.stringify(result).includes('do-not-echo'), false);
});

test('strict request handling, safe errors and protocol fallback', { timeout: 5000 }, async t => {
  const c = client(t);
  assert.equal((await c.initialize('2099-01-01')).result.protocolVersion, '2025-11-25');
  assert.equal((await c.request('ping', {}, 'unique')).result !== undefined, true);
  assert.equal((await c.request('ping', {}, 'unique')).error.code, -32600);
  assert.equal((await c.request('ping', {}, null)).id, null);
  assert.equal((await c.request('ping', {}, 1.5)).error.code, -32600);
  assert.equal((await c.request('secret-method-name')).error.message, 'Method not found');
  assert.equal((await c.request('initialize')).error.message, 'Already initialized');
});

test('oversized frame terminates without echoing input', { timeout: 5000 }, async t => {
  const c = client(t);
  c.child.stdin.on('error', () => {});
  c.raw('private-sentinel'+ 'x'.repeat(65_536));
  await c.exit;
  assert.match(c.stderr(), /frame-limit/);
  assert.equal(c.stderr().includes('private-sentinel'), false);
});

test('100th diagnostic call is returned before bounded termination', { timeout: 10000 }, async t => {
  const c = client(t); await c.initialize();
  for (let n = 1; n <= 100; n++) {
    const value = await c.probe({});
    assert.equal(value.call_ordinal, n);
    assert.equal(value.remaining_calls, 100-n);
  }
  await c.exit;
  assert.match(c.stderr(), /call-limit/);
});

test('fragmented Unicode frames preserve exact byte eligibility without leaking raw identities', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  const frame = Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id: 'fragmented', method: 'tools/call',
    params: { name: 'probe_identity', arguments: {}, _meta: { sessionId: 'é'.repeat(100), threadId: 'é'.repeat(101) } } })}\n`);
  const split = frame.indexOf(Buffer.from('é')) + 1;
  c.raw(frame.subarray(0, split));
  c.raw(frame.subarray(split));
  const response = await c.next();
  const observation = JSON.parse(response.result.content[0].text);
  assert.equal(observation.metadata.sessionId.eligible, true);
  assert.equal(observation.metadata.threadId.eligible, false);
  assert.equal(observation.metadata.threadId.fingerprint, undefined);
  assert.equal(JSON.stringify(response).includes('é'), false);
});

test('malformed JSON and invalid UTF-8 are contained and do not contaminate the next request', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  c.raw('private-secret-not-json\n');
  assert.equal((await c.next()).error.code, -32700);
  c.raw(Buffer.from([0xc3, 0x28, 0x0a]));
  assert.equal((await c.next()).error.code, -32700);
  const response = await c.request('ping');
  assert.deepEqual(response.result, {});
  assert.equal(c.stderr().includes('private-secret'), false);
});

test('unrecognized metadata and inherited-looking keys never appear in diagnostic output', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  const metadata = JSON.parse('{"__proto__":{"sessionId":"private-prototype"},"authorization":"private-token","vendor_new_identity":"private-unknown","nested":{"threadId":"private-nested"}}');
  const observation = await c.probe(metadata);
  assert.equal(observation.authority_established, false);
  assert.deepEqual(observation.metadata.sessionId, { present: false });
  const serialized = JSON.stringify(observation) + c.stderr();
  for (const value of ['__proto__', 'authorization', 'vendor_new_identity', 'private-prototype', 'private-token', 'private-unknown', 'private-nested']) {
    assert.equal(serialized.includes(value), false);
  }
});

test('bounded burst drains every accepted response before call-limit exit', { timeout: 10000 }, async t => {
  const c = client(t); await c.initialize();
  c.child.stdout.pause();
  const frames = Array.from({ length: 100 }, (_, i) => JSON.stringify({ jsonrpc: '2.0', id: `burst-${i}`,
    method: 'tools/call', params: { name: 'probe_identity', arguments: {}, _meta: { sessionId: 'synthetic-burst' } } })).join('\n') + '\n';
  c.raw(frames);
  await new Promise(resolve => setTimeout(resolve, 50));
  c.child.stdout.resume();
  for (let i = 0; i < 100; i++) {
    const response = await c.next();
    assert.equal(response.id, `burst-${i}`);
    assert.equal(JSON.parse(response.result.content[0].text).call_ordinal, i + 1);
  }
  await c.exit;
  assert.match(c.stderr(), /call-limit/);
});

test('partial input at EOF has a static diagnostic and no leaked payload', { timeout: 5000 }, async t => {
  const c = client(t);
  c.child.stdin.end('private-truncated-payload');
  await c.exit;
  assert.match(c.stderr(), /truncated-input/);
  assert.equal(c.stderr().includes('private-truncated-payload'), false);
});

test('malformed recognizable notifications neither reply nor advance initialization', { timeout: 5000 }, async t => {
  const c = client(t);
  const initialized = await c.request('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'synthetic-only', version: '0' },
  }, 'init');
  assert.ok(initialized.result);
  c.raw(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: [] })}\n`);
  const before = await c.request('tools/list', {}, 'before');
  assert.equal(before.id, 'before');
  assert.equal(before.error.code, -32000);
  c.notify('notifications/initialized');
  const after = await c.request('tools/list', {}, 'after');
  assert.equal(after.id, 'after');
  assert.equal(after.result.tools[0].name, 'probe_identity');
});

test('legacy protocol requests negotiate a supported non-batch protocol', { timeout: 5000 }, async t => {
  for (const requested of ['2025-03-26', '2024-11-05']) {
    const c = client(t);
    const response = await c.initialize(requested);
    assert.equal(response.result.protocolVersion, '2025-11-25');
    assert.notEqual(response.result.protocolVersion, requested);
  }
});

test('overlong idless notification is ignored without a response', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  c.raw(`${JSON.stringify({ jsonrpc: '2.0', method: 'private-notification-'.repeat(10), params: [] })}\n`);
  const response = await c.request('ping', {}, 'barrier');
  assert.equal(response.id, 'barrier');
  assert.deepEqual(response.result, {});
  assert.equal(c.stderr().includes('private-notification'), false);
});

test('distinct lone-surrogate identities retain distinct stable fingerprints without raw leakage', { timeout: 5000 }, async t => {
  const c = client(t); await c.initialize();
  const first = await c.probe({ sessionId: '\ud800' });
  const second = await c.probe({ sessionId: '\ud801' });
  const repeated = await c.probe({ sessionId: '\ud800' });
  assert.equal(first.metadata.sessionId.eligible, true);
  assert.equal(second.metadata.sessionId.eligible, true);
  assert.notEqual(first.metadata.sessionId.fingerprint, second.metadata.sessionId.fingerprint);
  assert.equal(first.metadata.sessionId.fingerprint, repeated.metadata.sessionId.fingerprint);
  const rendered = JSON.stringify([first, second, repeated]) + c.stderr();
  for (const raw of ['\\ud800', '\\ud801', '\ud800', '\ud801']) assert.equal(rendered.includes(raw), false);
});
