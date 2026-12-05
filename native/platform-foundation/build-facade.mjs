import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

if (process.versions.node !== '26.13.0') throw new Error('Build requires Node 26.13.0');
if (process.argv.slice(2).some(value => value !== '--noEmit')) throw new Error('Unknown facade build option');
const root = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// The standalone native directory is intentionally outside workspace installation. Reuse
// the root's pinned compiler, invoking its Node entrypoint without a shell or global tool.
const compiler = join(dirname(require.resolve('@typescript/native/package.json')), 'bin/tsc');
const out = spawnSync(process.execPath, [compiler, '-p', join(root, 'tsconfig.json'), ...process.argv.slice(2)], {
  cwd: root, stdio: 'inherit', timeout: 120_000, shell: false,
});
if (out.error) throw out.error;
if (out.status !== 0) throw new Error(`Facade compiler exited ${out.status}`);
