import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.versions.node !== '26.13.0') throw new Error('Selection parser check requires Node 26.13.0');
const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, 'dist');
mkdirSync(out, { recursive: true });
const sources = [join(root, 'src/runtime-selection-parser.cc'),
  join(root, 'test/runtime-selection-parser-driver.cc')];
const binary = join(out, process.platform === 'win32' ? 'selection-parser-driver.exe' : 'selection-parser-driver');
const command = process.platform === 'win32' ? 'cl.exe' : process.env.CXX ?? 'c++';
const args = process.platform === 'win32'
  ? ['/nologo', '/std:c++17', '/EHsc', '/W4', '/WX', ...sources, `/Fo${out}\\`,
    '/link', `/OUT:${binary}`]
  : ['-std=c++17', '-Wall', '-Wextra', '-Werror', ...sources, '-o', binary];
const build = spawnSync(command, args, { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
if (build.error) throw build.error;
if (build.status !== 0) throw new Error(`Selection parser compiler exited ${build.status}`);

const test = spawnSync(process.execPath,
  ['--test', join(root, 'test/runtime-selection-parser.test.mjs'),
    join(root, 'test/runtime-selection.test.mjs')],
  { cwd: root, stdio: 'inherit', timeout: 30_000, shell: false,
    env: { ...process.env, KOM_SELECTION_PARSER_DRIVER: binary } });
if (test.error) throw test.error;
if (test.status !== 0) throw new Error(`Selection parser test exited ${test.status}`);
