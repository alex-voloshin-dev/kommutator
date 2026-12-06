import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { decodeRuntimeSelection } from '../dist/runtime-selection.js';

const binary = process.env.KOM_SELECTION_PARSER_DRIVER;
assert.ok(binary, 'compile the standalone parser driver and set KOM_SELECTION_PARSER_DRIVER');
const profileId = '3def1731-9674-4a67-a2c0-395ba97d4e64';
const activationEpoch = 'a4be7e47-331f-4b33-9458-348ea9e10349';
const selection = {
  format: 'selected-runtime-v1', profileId, digest: 'a'.repeat(64),
  runtimeContract: 5, daemonSchema: 7, activationEpoch,
};
const encoder = new TextEncoder();
const encode = value => encoder.encode(JSON.stringify(value));

function runNative(cases, expected = profileId) {
  const input = `${cases.map(value => Buffer.from(value.bytes).toString('hex')).join('\n')}\n`;
  const result = spawnSync(resolve(binary), [expected], { input, encoding: 'utf8', timeout: 5000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return splitDriverLines(result.stdout);
}

function splitDriverLines(output) {
  return output.trimEnd().split(/\r?\n/);
}

test('native parser driver results accept Windows CRLF', () => {
  assert.deepEqual(splitDriverLines('accepted\tprofile\r\nselection-mismatch\r\n'),
    ['accepted\tprofile', 'selection-mismatch']);
});

test('standalone native parser and advisory TypeScript decoder agree on selected-runtime corpus', () => {
  const valid = encode(selection);
  const cases = [
    { bytes: valid, outcome: 'accepted' },
    { bytes: encoder.encode(` \t${JSON.stringify(selection)}\r\n`), outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).padEnd(4096)), outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"profileId":', '"\\u0070rofileId":')),
      outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5', '"runtimeContract":5e0')),
      outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5', '"runtimeContract":5.0')),
      outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
      '"runtimeContract":4.294967295e9')), outcome: 'accepted' },
    { bytes: encode({ ...selection, runtimeContract: 0xffffffff }), outcome: 'accepted' },
    { bytes: new Uint8Array(), outcome: 'selection-mismatch' },
    { bytes: new Uint8Array([0xc3, 0x28]), outcome: 'selection-mismatch' },
    { bytes: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), valid]), outcome: 'selection-mismatch' },
    { bytes: new Uint8Array(4097), outcome: 'selection-mismatch' },
    { bytes: encoder.encode('{'), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, digest: 'A'.repeat(64) }), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, activationEpoch: 'missing' }), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, profileId: '7d448790-7824-47e2-a5f5-546ba7d755bd' }),
      outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, extra: 1 }), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, runtimeContract: 0 }), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, daemonSchema: 0x100000000 }), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, runtimeContract: 5.1 }), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
      '"runtimeContract":5e-1')), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
      '"runtimeContract":4294967296')), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
      '"runtimeContract":5e309')), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
      '"runtimeContract":05')), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
      '"runtimeContract":-1')), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"format":"selected-runtime-v1"',
      '"format":"selected-\\u0000runtime-v1"')), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, digest: `é${'a'.repeat(63)}` }), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"profileId":',
      `"profileId":"${profileId}","profileId":`)), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"profileId":',
      `"\\u0070rofileId":"${profileId}","profileId":`)), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, digest: undefined }), outcome: 'selection-mismatch' },
  ];
  const native = runNative(cases);
  assert.equal(native.length, cases.length);
  for (const [index, entry] of cases.entries()) {
    const [status, ...fields] = native[index].split('\t');
    assert.equal(status, entry.outcome, `native case ${index}`);
    if (entry.outcome === 'accepted') {
      const decoded = decodeRuntimeSelection(entry.bytes, profileId);
      assert.deepEqual(fields, [decoded.profileId, decoded.digest, String(decoded.runtimeContract),
        String(decoded.daemonSchema), decoded.activationEpoch], `native fields case ${index}`);
    } else {
      assert.deepEqual(fields, [], `native fields case ${index}`);
      assert.throws(() => decodeRuntimeSelection(entry.bytes, profileId),
        error => error?.code === entry.outcome, `TypeScript case ${index}`);
    }
  }
  assert.deepEqual(runNative([{ bytes: valid }], 'NOT-A-UUID'), ['invalid-argument']);
  assert.throws(() => decodeRuntimeSelection(valid, 'NOT-A-UUID'), error => error?.code === 'invalid-argument');
  for (const sentinel of ['00000000-0000-0000-0000-000000000000',
    'ffffffff-ffff-ffff-ffff-ffffffffffff']) {
    const bytes = encode({ ...selection, profileId: sentinel });
    assert.equal(runNative([{ bytes }], sentinel)[0],
      `accepted\t${sentinel}\t${selection.digest}\t5\t7\t${activationEpoch}`);
    assert.equal(decodeRuntimeSelection(bytes, sentinel).profileId, sentinel);
    const wrongEpoch = encode({ ...selection, profileId: sentinel, activationEpoch: sentinel });
    assert.deepEqual(runNative([{ bytes: wrongEpoch }], sentinel), ['selection-mismatch']);
    assert.throws(() => decodeRuntimeSelection(wrongEpoch, sentinel),
      error => error?.code === 'selection-mismatch');
  }
  assert.deepEqual(runNative([{ bytes: valid }], profileId.toUpperCase()), ['invalid-argument']);
  assert.throws(() => decodeRuntimeSelection(valid, profileId.toUpperCase()),
    error => error?.code === 'invalid-argument');
});

test('native parser rejects values made integral only by JavaScript rounding', () => {
  const rounded = encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5',
    '"runtimeContract":5.0000000000000001'));
  assert.deepEqual(runNative([{ bytes: rounded }]), ['selection-mismatch']);
  assert.equal(decodeRuntimeSelection(rounded, profileId).runtimeContract, 5);
});
