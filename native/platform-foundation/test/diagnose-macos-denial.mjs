// Diagnostic only: deprecated sandbox-exec/SBPL is not a shipping dependency.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { constants, accessSync } from 'node:fs';
import { once } from 'node:events';
import { release, constants as osConstants } from 'node:os';
import { fileURLToPath } from 'node:url';
import { openProcess } from '../index.mjs';
import { diagnosticBudget } from './diagnostic-budget.mjs';

assert.equal(process.platform, 'darwin', 'macOS diagnostic requires the actual target');
assert.equal(process.arch, 'arm64');
assert.equal(process.versions.node, '26.13.0');
const evidence = { diagnostic_only: true, platform: process.platform, arch: process.arch, os_release: release(), node: process.version, stages: [] };
const sandbox = '/usr/bin/sandbox-exec';
const harness = fileURLToPath(new URL('../dist/macos-denial-harness', import.meta.url));
const profile = '(version 1)(allow default)(deny process-info-pidinfo)';
let target, exited, witness, watchdog, failure;
let targetStderr = '';
const budget = diagnosticBudget();
function execute(stage, command, args) {
  const result = budget.run(command, args);
  evidence.stages.push({ stage, status: result.status, signal: result.signal, error: result.error?.code ?? null, stderr: result.stderr?.slice(0, 8192) ?? '' });
  budget.check();
  assert.equal(result.error, undefined, `${stage}: launch/timeout/output failure`);
  assert.equal(result.status, 0, `${stage}: executable did not confirm expected result`);
  return JSON.parse(result.stdout);
}
try {
  // Unavailability and unrecognized/ineffective profiles fail, never skip or qualify.
  accessSync(sandbox, constants.X_OK);
  evidence.sandbox_available = true;
  target = fork(new URL('./child.mjs', import.meta.url), ['process'], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  target.stderr.on('data', chunk => { targetStderr = (targetStderr + chunk.toString()).slice(-8192); });
  exited = once(target, 'exit');
  const deadline = new Promise((_, reject) => {
    watchdog = setTimeout(() => { target.kill('SIGKILL'); reject(new Error('Diagnostic target deadline')); }, 12000);
  });
  const [ready] = await Promise.race([
    once(target, 'message'),
    exited.then(() => { throw new Error('Target exited before readiness'); }),
    deadline,
  ]);
  assert.deepEqual(ready, { ready: true });
  budget.check();
  witness = openProcess(target.pid);
  const before = witness.snapshot();
  assert.equal(before.state, 'alive');
  evidence.baseline = execute('baseline', harness, ['baseline', String(target.pid)]);
  assert.equal(evidence.baseline.birth, before.birth);
  evidence.denied = execute('sandbox-denial', sandbox, ['-p', profile, harness, 'denied', String(target.pid)]);
  assert.equal(evidence.denied.mode, 'denied');
  assert.equal(evidence.denied.raw_bytes, 0);
  assert.ok([osConstants.errno.EPERM, osConstants.errno.EACCES].includes(evidence.denied.raw_errno));
  assert.deepEqual(evidence.denied.snapshots, [{ state: 'unknown', birth: null }, { state: 'unknown', birth: null }]);
  const after = witness.snapshot();
  assert.deepEqual(after, before, 'unsandboxed target identity must remain live and unchanged');
  assert.equal(target.exitCode, null);
  assert.equal(target.signalCode, null);
  evidence.target_same_birth_after = true;
  budget.check();
  evidence.result = 'confirmed-diagnostic';
} catch (error) {
  evidence.result = 'failed-diagnostic';
  failure = error;
} finally {
  clearTimeout(watchdog);
  try {
    witness?.close();
    if (target) {
      if (target.exitCode === null && target.signalCode === null) target.kill('SIGKILL');
      let cleanupTimer;
      try {
        await Promise.race([exited, new Promise((_, reject) => {
          cleanupTimer = setTimeout(() => reject(new Error('Diagnostic target cleanup timeout')), 2000);
        })]);
      } finally { clearTimeout(cleanupTimer); }
    }
  } catch (cleanupError) {
    evidence.result = 'failed-diagnostic';
    evidence.cleanup_failed = true;
    failure = failure ? new AggregateError([failure, cleanupError], 'Diagnostic and cleanup failed') : cleanupError;
  }
  if (targetStderr) evidence.target_stderr = targetStderr;
  console.log(JSON.stringify(evidence));
}
if (failure) throw failure;
