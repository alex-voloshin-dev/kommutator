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
  return result.stdout.trimEnd().split('\n');
}

test('native worker parser and advisory TypeScript decoder agree on selected-runtime corpus', () => {
  const valid = encode(selection);
  const cases = [
    { bytes: valid, outcome: 'accepted' },
    { bytes: encoder.encode(` \t${JSON.stringify(selection)}\r\n`), outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).padEnd(4096)), outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"profileId":', '"\\u0070rofileId":')),
      outcome: 'accepted' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"runtimeContract":5', '"runtimeContract":5e0')),
      outcome: 'accepted' },
    { bytes: new Uint8Array(), outcome: 'selection-mismatch' },
    { bytes: new Uint8Array([0xc3, 0x28]), outcome: 'selection-mismatch' },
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
    { bytes: encoder.encode(JSON.stringify(selection).replace('"profileId":',
      `"profileId":"${profileId}","profileId":`)), outcome: 'selection-mismatch' },
    { bytes: encoder.encode(JSON.stringify(selection).replace('"profileId":',
      `"\\u0070rofileId":"${profileId}","profileId":`)), outcome: 'selection-mismatch' },
    { bytes: encode({ ...selection, digest: undefined }), outcome: 'selection-mismatch' },
  ];
  const native = runNative(cases);
  assert.equal(native.length, cases.length);
  for (const [index, entry] of cases.entries()) {
    assert.equal(native[index], entry.outcome, `native case ${index}`);
    try {
      decodeRuntimeSelection(entry.bytes, profileId);
      assert.equal(entry.outcome, 'accepted', `TypeScript case ${index}`);
    } catch (error) {
      assert.equal(error.code, entry.outcome, `TypeScript case ${index}`);
    }
  }
  assert.deepEqual(runNative([{ bytes: valid }], 'NOT-A-UUID'), ['invalid-argument']);
  assert.throws(() => decodeRuntimeSelection(valid, 'NOT-A-UUID'), error => error?.code === 'invalid-argument');
});
