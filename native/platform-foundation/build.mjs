import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.versions.node !== '26.13.0') throw new Error('Build requires Node 26.13.0');
if (!['win32', 'darwin', 'linux'].includes(process.platform)) throw new Error('Unsupported native target');
const root = dirname(fileURLToPath(import.meta.url));
const headers = process.env.KOM_NODE_HEADERS ?? resolve(dirname(process.execPath), '../include/node');
if (!existsSync(join(headers, 'node_api.h'))) throw new Error('Set KOM_NODE_HEADERS to verified Node 26.13.0 include/node');
const out = join(root, 'dist');
mkdirSync(out, { recursive: true });
const source = join(root, 'src/foundation.cc');
const sources = ['profiles.cc', 'ipc.cc', 'ipc-darwin.cc', 'ipc-windows.cc', 'peer-process.cc',
  'runtime-selection-parser.cc', 'runtime-read.cc'].map(name => join(root, 'src', name));
const target = join(out, 'foundation.node');
let command; let args;
if (process.platform === 'win32') {
  const library = process.env.KOM_NODE_LIBRARY;
  if (!library || !existsSync(library)) throw new Error('Set KOM_NODE_LIBRARY to verified Node 26.13.0 node.lib');
  command = 'cl.exe';
  args = ['/nologo', '/std:c++17', '/EHsc', '/W4', '/WX', '/LD', '/DNAPI_VERSION=8', '/DWIN32_LEAN_AND_MEAN', '/DNOMINMAX', `/I${headers}`, source, ...sources,
    `/Fo${out}\\`, '/link', `/OUT:${target}`, library, 'advapi32.lib', 'bcrypt.lib'];
} else {
  command = process.env.CXX ?? 'c++';
  args = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-fPIC', '-pthread', '-fvisibility=hidden', '-DNAPI_VERSION=8', '-I', headers, source, ...sources,
    ...(process.platform === 'darwin' ? ['-bundle', '-undefined', 'dynamic_lookup'] : ['-shared']), '-o', target];
}
const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`Native compiler exited ${result.status}`);

// Fault/barrier controls exist only in this separately named, unshipped test addon.
const testTarget = join(out, 'foundation-test.node');
const testArgs = process.platform === 'win32'
  ? ['/DKOM_PROFILE_TESTING', ...args.map(arg => arg === `/OUT:${target}` ? `/OUT:${testTarget}` : arg)]
  : [...(process.platform === 'linux' ? ['-DKOM_IPC_CONTROL', join(root, 'test/ipc-control-backend.cc')] : []), '-DKOM_PROFILE_TESTING', ...args.map(arg => arg === target ? testTarget : arg)];
const testBuild = spawnSync(command, testArgs, { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
if (testBuild.error) throw testBuild.error;
if (testBuild.status !== 0) throw new Error(`Native test compiler exited ${testBuild.status}`);

// Build this test executable separately: no test exports or token APIs enter the addon.
if (process.platform === 'win32') {
  const harness = spawnSync('cl.exe', [
    '/nologo', '/std:c++17', '/EHsc', '/W4', '/WX', '/DWIN32_LEAN_AND_MEAN', '/DNOMINMAX',
    join(root, 'test/denial-harness.cc'), `/Fo${join(out, 'denial-harness.obj')}`,
    '/link', `/OUT:${join(out, 'denial-harness.exe')}`, 'advapi32.lib',
  ], { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
  if (harness.error) throw harness.error;
  if (harness.status !== 0) throw new Error(`Native test compiler exited ${harness.status}`);
  const ipcFixture = spawnSync('cl.exe', [
    '/nologo', '/std:c++17', '/EHsc', '/W4', '/WX', '/DWIN32_LEAN_AND_MEAN', '/DNOMINMAX', `/I${headers}`,
    join(root, 'test/ipc-windows-fixture.cc'), join(root, 'src/peer-process.cc'), `/Fo${out}\\`,
    '/link', `/OUT:${join(out, 'ipc-windows-fixture.exe')}`, 'advapi32.lib', 'bcrypt.lib',
  ], { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
  if (ipcFixture.error) throw ipcFixture.error;
  if (ipcFixture.status !== 0) throw new Error(`IPC fixture compiler exited ${ipcFixture.status}`);

}

// Isolated diagnostic executable; sandbox-exec is invoked only by the macOS CI test.
if (process.platform === 'darwin') {
  const diagnostic = spawnSync(command, [
    '-std=c++17', '-Wall', '-Wextra', '-Werror', join(root, 'test/macos-denial-harness.cc'),
    '-lproc', '-o', join(out, 'macos-denial-harness'),
  ], { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
  if (diagnostic.error) throw diagnostic.error;
  if (diagnostic.status !== 0) throw new Error(`Native diagnostic compiler exited ${diagnostic.status}`);
  const profilesDiagnostic = spawnSync(command, [
    '-std=c++17', '-Wall', '-Wextra', '-Werror', join(root, 'test/profile-acl-diagnostic.cc'),
    '-o', join(out, 'macos-profile-acl-diagnostic'),
  ], { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
  if (profilesDiagnostic.error) throw profilesDiagnostic.error;
  if (profilesDiagnostic.status !== 0) throw new Error(`Profile diagnostic compiler exited ${profilesDiagnostic.status}`);
  const ipcFixture = spawnSync(command, [
    '-std=c++17', '-Wall', '-Wextra', '-Werror', '-pthread', '-I', headers,
    join(root, 'test/ipc-darwin-fixture.cc'), join(root, 'src/peer-process.cc'),
    '-lproc', '-o', join(out, 'ipc-darwin-fixture'),
  ], { cwd: root, stdio: 'inherit', timeout: 120_000, shell: false });
  if (ipcFixture.error) throw ipcFixture.error;
  if (ipcFixture.status !== 0) throw new Error(`Darwin IPC fixture compiler exited ${ipcFixture.status}`);
}
