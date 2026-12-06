import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addonSourceFiles } from '../addon-sources.mjs';

assert.equal(process.platform, 'darwin'); assert.equal(process.versions.node, '26.13.0');
const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist/symbol-binding-diagnostic'); mkdirSync(out, { recursive: true });
const headers = process.env.KOM_NODE_HEADERS ?? resolve(dirname(process.execPath), '../include/node');
const started = Date.now();
function run(command, args, input = undefined) {
  const remaining = 45000 - (Date.now() - started); assert.ok(remaining > 0, 'diagnostic deadline');
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: Math.min(15000, remaining), maxBuffer: 1048576, shell: false, input });
  assert.ifError(result.error);
  const output = `${result.stdout}\n${result.stderr}`;
  assert.equal(result.signal, null, output);
  assert.equal(result.status, 0, output);
  return result.stdout;
}
for (const testing of [false, true]) {
  run(process.env.CXX ?? 'c++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-fPIC', '-fvisibility=hidden',
    '-pthread', '-DNAPI_VERSION=8', ...(testing ? ['-DKOM_PROFILE_TESTING'] : []), '-I', headers,
    ...addonSourceFiles.map(name => join(root, 'src', name)),
    '-bundle', '-undefined', 'dynamic_lookup',
    '-o', join(out, testing ? 'testing.node' : 'production.node')]);
}
for (const [label, production, testing] of [
  ['ordinary', join(root, 'dist/foundation.node'), join(root, 'dist/foundation-test.node')],
  ['hidden-control', join(out, 'production.node'), join(out, 'testing.node')],
]) {
  for (const [role, path] of [['production', production], ['testing', testing]]) {
    const symbols = run('/usr/bin/nm', ['-m', '-g', path]).split('\n').filter(line => /n03|napi_register_module|node_api_module_get_api_version/.test(line)).map(line => line.replace(/^[0-9a-fA-F]+ /, ''));
    assert.ok(symbols.some(line => line.includes('napi_register_module_v1')));
    assert.equal(symbols.length, 2, 'N03 exports must be hidden while both NAPI entrypoints remain');
    assert.ok(symbols.every(line => /napi_register_module|node_api_module_get_api_version/.test(line)));
    const undefinedNative = run('/usr/bin/nm', ['-u', path]);
    assert.doesNotMatch(undefinedNative, /initialize_runtime_read|parse_runtime_selection/,
      'Foundation runtime sources must resolve inside every addon variant');
    console.log(JSON.stringify({ label, role, symbols }));
  }
  for (const order of ['production,testing', 'testing,production']) {
    for (const action of ['fail', 'pause']) {
      const output = run(process.execPath, [join(root, 'test/symbol-binding-child.mjs'), production, testing, order, action], '\n');
      console.log(JSON.stringify({ label, order, action, output }));
      {
        const lines = output.trim().split('\n'); const result = JSON.parse(lines.at(-1));
        assert.equal(result.production, 'published');
        assert.equal(result.testing, action === 'fail' ? 'io-unavailable' : 'published');
        assert.equal(lines.includes('pause:prewrite'), action === 'pause');
        if (action === 'pause') assert.ok(lines.indexOf('pause:prewrite') > lines.indexOf('testing-write'));
      }
    }
  }
}
