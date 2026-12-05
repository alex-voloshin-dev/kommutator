// Test-only bootstrap. The parent owns a kill-on-close Windows job for this tree.
import { openSync, closeSync, writeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
if (process.platform !== 'win32' || process.versions.node !== '26.13.0' || process.argv.length !== 3) {
  throw new Error('Unexpected restricted test runtime');
}
const fd = openSync(process.argv[2], 'wx', 0o600);
let bytes = 0;
const watchdog = setTimeout(() => process.exit(124), 80_000);
try {
  const tests = run({ files: [fileURLToPath(new URL('./foundation.test.mjs', import.meta.url))], timeout: 60_000 });
  tests.on('test:fail', () => { process.exitCode = 1; });
  const report = tests.compose(spec);
  for await (const chunk of report) {
    const data = Buffer.from(chunk);
    bytes += data.length;
    if (bytes > 1024 * 1024) throw new Error('Test output limit exceeded');
    writeSync(fd, data);
  }
} finally { clearTimeout(watchdog); closeSync(fd); }
