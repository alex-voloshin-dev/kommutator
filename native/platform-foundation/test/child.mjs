import { acquireLease } from '../index.mjs';
const mode = process.argv[2];
if (mode === 'process') {
  process.send({ ready: true });
  setInterval(() => {}, 1_000);
} else if (mode === 'lease') {
  try {
    const lease = acquireLease(process.argv[3]);
    process.send({ acquired: true, identity: lease.identity });
    process.on('message', message => {
      if (message === 'close') { lease.close(); process.exit(0); }
    });
  } catch (error) {
    process.send({ acquired: false, code: error.code }, () => process.exit(0));
  }
} else {
  throw new Error('Unknown fixture mode');
}
// Fixture watchdog only; no production timeout policy is changed.
setTimeout(() => process.exit(2), 15_000).unref();
