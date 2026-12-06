import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeRuntimeSelection } from '../dist/runtime-selection.js';

const profileId = '3def1731-9674-4a67-a2c0-395ba97d4e64';
const activationEpoch = 'a4be7e47-331f-4b33-9458-348ea9e10349';
const selection = {
  format: 'selected-runtime-v1', profileId, digest: 'a'.repeat(64),
  runtimeContract: 5, daemonSchema: 7, activationEpoch,
};
const encode = value => new TextEncoder().encode(JSON.stringify(value));
const reject = (bytes, code = 'selection-mismatch', expected = profileId) =>
  assert.throws(() => decodeRuntimeSelection(bytes, expected), error => error?.code === code);

test('bounded selected runtime record is frozen and tied to the verified profile', () => {
  const parsed = decodeRuntimeSelection(encode(selection), profileId);
  assert.deepEqual(parsed, selection);
  assert.equal(Object.isFrozen(parsed), true);
  reject(encode(selection), 'selection-mismatch', '7d448790-7824-47e2-a5f5-546ba7d755bd');
  reject(encode(selection), 'invalid-argument', 'NOT-A-UUID');
});

test('selection accepts N03-valid profile UUID sentinels without relaxing epoch UUIDs', () => {
  for (const sentinel of ['00000000-0000-0000-0000-000000000000',
    'ffffffff-ffff-ffff-ffff-ffffffffffff']) {
    const bytes = encode({ ...selection, profileId: sentinel });
    assert.equal(decodeRuntimeSelection(bytes, sentinel).profileId, sentinel);
    reject(encode({ ...selection, profileId: sentinel, activationEpoch: sentinel }),
      'selection-mismatch', sentinel);
  }
  reject(encode(selection), 'invalid-argument', profileId.toUpperCase());
});

test('selection codec rejects wrong shapes, unknown fields and duplicate names', () => {
  for (const value of [null, [], 1, 'x', {}, { ...selection, format: 'selected-runtime-v2' },
    { ...selection, extra: true }, { ...selection, profileId: '3DEF1731-9674-4A67-A2C0-395BA97D4E64' },
    { ...selection, activationEpoch: 'missing' }, { ...selection, digest: 'A'.repeat(64) },
    { ...selection, runtimeContract: 0 }, { ...selection, runtimeContract: 0x100000000 },
    { ...selection, runtimeContract: 5.1 }, { ...selection, daemonSchema: -1 }]) reject(encode(value));
  for (const key of Object.keys(selection)) {
    const incomplete = { ...selection };
    delete incomplete[key];
    reject(encode(incomplete));
  }
  const raw = JSON.stringify(selection);
  reject(new TextEncoder().encode(raw.replace('"profileId":', `"profileId":"${profileId}","profileId":`)));
  reject(new TextEncoder().encode(raw.replace('"profileId":', '"\\u0070rofileId":"other","profileId":')));
});

test('selection codec accepts JSON whitespace but rejects malformed UTF-8 and size boundaries', () => {
  assert.deepEqual(decodeRuntimeSelection(new TextEncoder().encode(`  ${JSON.stringify(selection)}\n`), profileId), selection);
  const maximum = new TextEncoder().encode(JSON.stringify(selection).padEnd(4_096));
  assert.equal(maximum.byteLength, 4_096);
  assert.deepEqual(decodeRuntimeSelection(maximum, profileId), selection);
  reject(new Uint8Array());
  reject(new Uint8Array([0xc3, 0x28]));
  reject(new Uint8Array(4_097));
  reject(encode(selection), 'invalid-argument', '');
  assert.throws(() => decodeRuntimeSelection(null, profileId), error => error?.code === 'invalid-argument');
});
