// Test-only positive control: simulate a suite ignoring a ready child's sanitizer abort.
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
if (process.argv[2] === 'child') {
  if (!process.send) throw new Error('Missing control IPC');
  process.send('ready', () => createRequire(import.meta.url)(process.argv[3]).fault());
} else {
  const child = fork(fileURLToPath(import.meta.url), ['child', process.argv[2]], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let ready = false;
  const timer = setTimeout(() => { child.kill('SIGKILL'); process.exitCode = 1; }, 10_000);
  child.on('message', value => { if (value === 'ready') ready = true; });
  child.on('error', () => { process.exitCode = 1; });
  child.on('close', (childStatus, childSignal) => {
    clearTimeout(timer);
    if (!ready) process.exitCode = 1;
    else console.log(JSON.stringify({ ready: true, deliberatelyIgnoredChildFailure: true, childStatus, childSignal }));
    // Deliberately ignore the exit status of the faulty child.
  });
}
