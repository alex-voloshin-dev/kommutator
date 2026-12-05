import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeStage, inspectReports, requireNoReports, stageCapture } from './stage.mjs';
import { requireSuccess } from './control.mjs';
function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'kom-memory-stage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test('zero-exit parent with child report fails the real-stage gate', async t => {
  const root = temporary(t); const directory = join(root, 'reports');
  const childCode = 'require("node:fs").writeFileSync(process.argv[1],"ERROR: AddressSanitizer: heap-buffer-overflow\\nWRITE of size 1");process.exit(1)';
  const code = `require('node:child_process').spawnSync(process.execPath,['-e',${JSON.stringify(childCode)},process.argv[1]],{stdio:'ignore'});`;
  const result = await executeStage(process.execPath, ['-e', code, join(directory, 'report.123')], {
    cwd: root, env: { ...process.env, ASAN_OPTIONS: 'halt_on_error=1' }, directory,
  });
  requireSuccess(result);
  assert.equal(result.reports.length, 1);
  assert.throws(() => requireNoReports(result.reports));
});
test('report collector fails closed on excess count, oversized file and unexpected entries', t => {
  const root = temporary(t);
  for (const kind of ['count', 'bytes', 'total', 'name', 'type']) {
    const directory = join(root, kind); mkdirSync(directory);
    if (kind === 'count') for (let i = 0; i < 65; i++) writeFileSync(join(directory, `report.${i}`), '');
    if (kind === 'bytes') writeFileSync(join(directory, 'report.1'), Buffer.alloc(1024 * 1024 + 1));
    if (kind === 'total') for (let i = 0; i < 9; i++) writeFileSync(join(directory, `report.${i}`), Buffer.alloc(1024 * 1024));
    if (kind === 'type') mkdirSync(join(directory, 'report.1'));
    if (kind === 'name') writeFileSync(join(directory, 'unrecognized'), '');
    assert.throws(() => inspectReports(directory, true));
  }
});
test('report overflow overrides an otherwise successful command', async t => {
  const root = temporary(t); const directory = join(root, 'reports');
  const result = await executeStage(process.execPath, ['-e',
    'require("node:fs").writeFileSync(process.argv[1],Buffer.alloc(1024*1024+1))', join(directory, 'report.1')], {
    cwd: root, env: process.env, directory,
  });
  assert.equal(result.error, 'REPORT_LIMIT');
  assert.throws(() => requireSuccess(result));
});
test('empty report directory permits a clean command; stage timeout fails', async t => {
  const root = temporary(t);
  const clean = await executeStage(process.execPath, ['-e', 'process.exit(0)'], {
    cwd: root, env: process.env, directory: join(root, 'clean'),
  });
  requireSuccess(clean); requireNoReports(clean.reports);
  const slow = await executeStage(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    cwd: root, env: process.env, directory: join(root, 'slow'), timeout: 100,
  });
  assert.ok(['ETIMEDOUT', 'DEADLINE'].includes(slow.error));
  assert.throws(() => requireSuccess(slow));
});

test('asynchronous stage output overflow cannot qualify a zero-exit command', async t => {
  const root = temporary(t);
  for (const stream of ['stdout', 'stderr']) {
    const result = await executeStage(process.execPath, ['-e', `process.${stream}.write('x'.repeat(2*1024*1024))`], {
      cwd: root, env: process.env, directory: join(root, stream),
    });
    assert.equal(result.error, 'ENOBUFS');
    assert.ok(Buffer.byteLength(result[stream]) <= 1024 * 1024);
    assert.throws(() => requireSuccess(result));
  }
});

test('report directories cannot be reused and a clean later stage excludes prior canary reports', async t => {
  const root = temporary(t); const directory = join(root, 'canary');
  const reported = await executeStage(process.execPath, ['-e',
    'require("node:fs").writeFileSync(process.argv[1],"synthetic report")', join(directory, 'report.123')], {
    cwd: root, env: process.env, directory,
  });
  requireSuccess(reported);
  assert.throws(() => requireNoReports(reported.reports));
  await assert.rejects(executeStage(process.execPath, ['-e', 'process.exit(0)'], {
    cwd: root, env: process.env, directory,
  }), { code: 'EEXIST' });
  const clean = await executeStage(process.execPath, ['-e', 'process.exit(0)'], {
    cwd: root, env: process.env, directory: join(root, 'real'),
  });
  requireSuccess(clean); requireNoReports(clean.reports);
  assert.equal(inspectReports(directory, true).length, 1);
});

test('raw stage capture preserves valid multibyte characters split across chunks', () => {
  const capture = stageCapture();
  const bytes = Buffer.from('€😀');
  // Deterministic one-byte chunk boundaries, including continuation bytes.
  for (let i = 0; i < bytes.length; i++) assert.equal(capture.append(bytes.subarray(i, i + 1)), true);
  assert.deepEqual(capture.finish(), { text: '€😀', truncated: false });
});
test('asynchronous invalid UTF-8 expansion rejects success and stays within the stored byte limit', async t => {
  const root = temporary(t);
  for (const stream of ['stdout', 'stderr']) {
    const result = await executeStage(process.execPath, ['-e',
      `process.${stream}.write(Buffer.alloc(400000,255))`], {
      cwd: root, env: process.env, directory: join(root, stream),
    });
    assert.equal(result.status, 0);
    assert.equal(result.error, 'CAPTURE_LIMIT');
    assert.ok(Buffer.byteLength(result[stream], 'utf8') <= 1024 * 1024);
    assert.throws(() => requireSuccess(result));
  }
});
