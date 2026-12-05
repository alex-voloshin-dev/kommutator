import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir, release } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diagnosticBudget } from './diagnostic-budget.mjs';

assert.equal(process.platform, 'darwin'); assert.equal(process.arch, 'arm64');
assert.equal(process.versions.node, '26.13.0');
const budget = diagnosticBudget();
const harness = fileURLToPath(new URL('../dist/macos-profile-acl-diagnostic', import.meta.url));
const owned = [];
function command(executable, args) {
  const result = budget.run(executable, args);
  assert.equal(result.error, undefined, result.error?.code);
  assert.equal(result.status, 0, result.stderr); budget.check();
  return result.stdout;
}
function fixture(base) {
  const path = mkdtempSync(join(realpathSync(base), 'kom-acl-diagnostic-')); owned.push(path);
  chmodSync(path, 0o700); command('/bin/chmod', ['-N', path]); return path;
}
function observe(label, path) {
  const prefixes = [];
  for (let current = path;; current = dirname(current)) {
    prefixes.unshift(current); if (dirname(current) === current) break;
  }
  const rows = command(harness, [path]).trim().split('\n').map(line => JSON.parse(line));
  assert.ok(rows.length > 0 && rows.length <= 32);
  console.log(JSON.stringify({ diagnostic_only: true, label, platform: process.platform,
    arch: process.arch, os_release: release(), node: process.version,
    observations: rows.map(row => ({ component: prefixes[row.depth], ...row })) }));
}
try {
  const temporary = fixture(tmpdir());
  observe('temporary-explicit-empty', temporary);
  command('/bin/chmod', ['+a', 'everyone allow read', temporary]);
  observe('temporary-explicit-allow', temporary);
  command('/bin/chmod', ['-N', temporary]);
  command('/bin/chmod', ['+a', 'everyone deny delete', temporary]);
  observe('temporary-explicit-deny', temporary);
  observe('default-home-new-empty-leaf', fixture(homedir()));
  budget.check();
} finally {
  // Repair only our new leaf ACLs so deny-delete fixtures can be removed. Existing
  // home/temp ancestor ownership, modes, ACLs and all user configuration stay untouched.
  const errors = [];
  for (const path of owned.reverse()) {
    try {
      const cleaned = spawnSync('/bin/chmod', ['-N', path], { timeout: 1000, maxBuffer: 1024, shell: false });
      assert.equal(cleaned.error, undefined); assert.equal(cleaned.status, 0);
    } catch (error) { errors.push(error); }
    try { rmSync(path, { recursive: true, force: true }); } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, 'diagnostic fixture cleanup failed');
}
