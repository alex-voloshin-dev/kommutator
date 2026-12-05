import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, delimiter } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { release, version } from 'node:os';
import { execute, requireCanary, requireSuccess } from './control.mjs';
import { executeStage, requireNoReports } from './stage.mjs';
import { compilerIdentity, requireCompilerObservation, darwinCompilerInvocation, runDarwinCompiler } from './compiler.mjs';
import { selectPreloadEnvironment } from './preload-runtime.cjs';
import { environmentEvidence } from './preload-probe.mjs';
import { ordinaryDriver, compilerEnvironment, sdkSnapshot } from './sdk-snapshot.mjs';

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(sourceRoot, '../..');
const output = process.argv[2];
if (process.argv.length !== 3 || !output || !/^(?:\/|[A-Za-z]:[\\/])/.test(output)) {
  throw new Error('Provide one absolute, nonexistent diagnostic output directory');
}
// Exclusive directory prevents overwriting another run or normal dist.
mkdirSync(output, { recursive: false });
const report = { result: 'failed', platform: process.platform, arch: process.arch,
  osRelease: release(), osVersion: version(), node: process.version, nodePath: process.execPath,
  source: {}, binaries: {}, commands: [], limits: 'ASan access diagnostics only; not leaks, races, OS handle leaks, Node/V8 instrumentation, isolation or vendor qualification' };
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
let sequence = 0;
function run(label, command, args, env = process.env, timeout = 30_000, expectedFailure = false) {
  const result = execute(command, args, { cwd: output, env, timeout });
  const stem = `${String(++sequence).padStart(2, '0')}-${label}`;
  writeFileSync(join(output, `${stem}.log`), `${result.stdout}\n${result.stderr}`);
  report.commands.push({ label, command, args, timeout, expectedFailure,
    status: result.status, signal: result.signal, error: result.error, log: `${stem}.log` });
  if (!expectedFailure) requireSuccess(result);
  return result;
}
async function stage(label, args, env, timeout = 30_000, expectedCanary = false, isolatedProcessGroup = false) {
  const stem = `${String(++sequence).padStart(2, '0')}-${label}`;
  const result = await executeStage(process.execPath, args, {
    cwd: output, env, directory: join(output, `asan-${stem}`), timeout, isolatedProcessGroup,
  });
  writeFileSync(join(output, `${stem}.log`), `${result.stdout}\n${result.stderr}`);
  writeFileSync(join(output, `${stem}-asan.log`), result.reports.map(r => `=== ${r.name} (${r.bytes} bytes) ===\n${r.text}`).join('\n'));
  report.commands.push({ label, command: process.execPath, args, timeout, expectedCanary,
    status: result.status, signal: result.signal, error: result.error, log: `${stem}.log`,
    asanLog: `${stem}-asan.log`, reports: result.reports.map(({ name, bytes }) => ({ name, bytes })) });
  if (!expectedCanary) { requireSuccess(result); requireNoReports(result.reports); }
  return result;
}
function detectionResult(result) {
  if (result.reports.length !== 1) throw new Error('Expected one canary ASan report');
  return { ...result, stderr: result.reports[0].text };
}
function collect(directory, prefix = '') {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) collect(join(directory, item.name), name);
    else if (item.isFile()) report.source[name] = hash(join(directory, item.name));
    else throw new Error('Unexpected nonregular diagnostic source');
  }
}
try {
  if (process.versions.node !== '26.13.0' ||
      !(process.platform === 'win32' && process.arch === 'x64' || process.platform === 'darwin' && process.arch === 'arm64')) {
    throw new Error('Requires pinned Windows x64 or macOS ARM64 Node 26.13.0');
  }
  report.nodeSha256 = hash(process.execPath);
  report.commit = run('commit', 'git', ['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
  report.dirty = run('status', 'git', ['-C', repo, 'status', '--porcelain', '--untracked-files=normal']).stdout.trim().length > 0;
  const root = join(output, 'isolated-foundation');
  mkdirSync(root);
  for (const entry of ['src', 'test', 'index.mjs', 'package.json']) cpSync(join(sourceRoot, entry), join(root, entry), { recursive: true });
  cpSync(join(sourceRoot, 'memory/canary.cc'), join(root, 'canary.cc'));
  collect(root);
  report.source['memory/run.mjs'] = hash(fileURLToPath(import.meta.url));
  report.source['memory/control.mjs'] = hash(join(sourceRoot, 'memory/control.mjs'));
  report.source['memory/sdk-snapshot.mjs'] = hash(join(sourceRoot, 'memory/sdk-snapshot.mjs'));
  report.source['memory/compiler.mjs'] = hash(join(sourceRoot, 'memory/compiler.mjs'));
  report.source['memory/stage.mjs'] = hash(join(sourceRoot, 'memory/stage.mjs'));
  for (const name of ['preload-runtime.cjs', 'preload-entry.cjs']) report.source[`memory/${name}`] = hash(join(sourceRoot, 'memory', name));
  report.source['memory/preload-probe.mjs'] = hash(join(sourceRoot, 'memory/preload-probe.mjs'));
  report.source['memory/child-canary.mjs'] = hash(join(sourceRoot, 'memory/child-canary.mjs'));
  report.source['workflow'] = hash(join(repo, '.github/workflows/native-memory.yml'));
  const dist = join(root, 'dist');
  mkdirSync(dist);
  const headers = process.env.KOM_NODE_HEADERS ?? resolve(dirname(process.execPath), '../include/node');
  const headerVersion = readFileSync(join(headers, 'node_version.h'), 'utf8');
  for (const [name, value] of [['MAJOR', '26'], ['MINOR', '13'], ['PATCH', '0']]) {
    if (!new RegExp(`^#define NODE_${name}_VERSION ${value}\\s*$`, 'm').test(headerVersion)) throw new Error('Incorrect Node headers');
  }
  report.headers = { path: realpathSync(headers), nodeVersionSha256: hash(join(headers, 'node_version.h')), nodeApiSha256: hash(join(headers, 'node_api.h')) };
  const env = { ...process.env };
  // This lane deliberately checks address errors only. Leak qualification is a separate gate.
  // No suppression files, interceptor bypasses or recover-on-error mode are used.
  env.ASAN_OPTIONS = 'detect_leaks=0:halt_on_error=1:abort_on_error=1';
  delete env.LSAN_OPTIONS;
  delete env.ASAN_SYMBOLIZER_PATH;
  report.asanOptions = env.ASAN_OPTIONS;
  let compiler; let compilerInfo; let flags; let runtime;
  if (process.platform === 'win32') {
    const located = run('compiler-path', 'where.exe', ['cl.exe']).stdout.trim().split(/\r?\n/)[0];
    compilerInfo = compilerIdentity(located);
    compiler = compilerInfo.path;
    report.compiler = { ...compilerInfo };
    // cl /Bv without an input reports its full version and exits nonzero by design.
    const info = run('compiler-version', compiler, ['/Bv'], process.env, 30_000, true);
    if (info.error || !/Microsoft.*C\/C\+\+|Compiler Version/.test(info.stdout + info.stderr)) throw new Error('Compiler version unavailable');
    runtime = join(dirname(compiler), 'clang_rt.asan_dynamic-x86_64.dll');
    if (!existsSync(runtime)) throw new Error('Matching MSVC ASan runtime unavailable');
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path');
    const inheritedPath = pathKey ? env[pathKey] : '';
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
    env.PATH = `${dirname(runtime)}${delimiter}${inheritedPath ?? ''}`;
    const library = process.env.KOM_NODE_LIBRARY;
    if (!library) throw new Error('Missing verified Node import library');
    report.nodeLibrarySha256 = hash(library);
    flags = ['/nologo', '/std:c++17', '/EHsc', '/W4', '/WX', '/MD', '/Zi', '/fsanitize=address',
      '/DNAPI_VERSION=8', '/DWIN32_LEAN_AND_MEAN', '/DNOMINMAX', `/I${headers}`];
    report.compiler = { ...compilerInfo, flags };
    report.runtime = { path: runtime, sha256: hash(runtime) };
    for (const [name, source, addon] of [['foundation', 'src/foundation.cc', true], ['canary', 'canary.cc', true], ['denial-harness', 'test/denial-harness.cc', false], ['ipc-windows-fixture', 'test/ipc-windows-fixture.cc', false]]) {
      run(`build-${name}`, compiler, [...flags, ...(addon ? ['/LD'] : []), join(root, source),
        ...(name === 'foundation' ? ['profiles.cc', 'ipc.cc', 'ipc-darwin.cc', 'ipc-windows.cc', 'peer-process.cc'].map(name => join(root, 'src', name)) : []),
        ...(name === 'ipc-windows-fixture' ? [join(root, 'src/peer-process.cc')] : []),
        `/Fo${dist}\\`, `/Fd${join(dist, `${name}-compiler.pdb`)}`, '/link', '/INCREMENTAL:NO', `/PDB:${join(dist, `${name}-link.pdb`)}`,
        `/OUT:${join(dist, `${name}.${addon ? 'node' : 'exe'}`)}`, ...(addon ? [library] : []), 'advapi32.lib', ...(['foundation', 'ipc-windows-fixture'].includes(name) ? ['bcrypt.lib'] : [])], process.env, 120_000);
    }
  } else {
    const invocation = darwinCompilerInvocation();
    compilerInfo = compilerIdentity(run('compiler-path', invocation.command, invocation.discoveryArgs).stdout.trim());
    compiler = compilerInfo.path;
    report.compilerInvocation = { ...invocation, wrapper: compilerIdentity(invocation.command) };
    const compile = (label, args, timeout = 30_000) =>
      runDarwinCompiler(run, label, args, process.env, timeout);
    report.compiler = { ...compilerInfo };
    compile('compiler-version', ['--version']);
    // Controlled observation of the first target's alias-loss hypothesis. The selected
    // SDK wrapper must succeed; direct-driver comparisons never authorize a fallback.
    const probe = join(root, 'compiler-header-control.cc');
    writeFileSync(probe, '#include <atomic>\nstd::atomic<int> value{0};\n');
    report.source['compiler-header-control.cc'] = hash(probe);
    report.compilerEnvironment = compilerEnvironment(process.env);
    report.ordinaryCompiler = ordinaryDriver(process.env);
    report.sdkComparisons = sdkSnapshot({ selectedDriver: compiler, defaultDriver: report.ordinaryCompiler.path,
      probe, isolatedCwd: output, foundationCwd: sourceRoot, env: process.env,
      record({ label, command, args, cwd, timeout, comparison, result }) {
        const stem = `${String(++sequence).padStart(2, '0')}-sdk-${label}`;
        writeFileSync(join(output, `${stem}.log`), `${result.stdout}\n${result.stderr}`);
        if (!comparison && ['sdk-path', 'sdk-version', 'sdk-build-version', 'sdk-driver'].includes(label)) {
          (report.sdk ??= {})[label] = result.stdout.trim();
        }
        report.commands.push({ label: `sdk-${label}`, command, args, cwd, timeout, comparison,
          status: result.status, signal: result.signal, error: result.error, log: `${stem}.log` });
      },
    });
    if (report.sdk['sdk-driver'] !== compilerInfo.path) {
      throw new Error('SDK compiler selection changed during discovery');
    }
    const comparison = run('resolved-driver-header-control', compilerInfo.resolvedPath,
      ['-std=c++17', '-fsyntax-only', probe], process.env, 30_000, true);
    requireCompilerObservation(comparison);
    compile('selected-driver-header-control', ['-std=c++17', '-fsyntax-only', probe]);
    const resources = compile('compiler-resources', ['-print-resource-dir']).stdout.trim();
    if (!resources || resources.length > 4096 || !resources.startsWith('/') || /[\r\n\0]/.test(resources)) {
      throw new Error('Invalid compiler resource directory');
    }
    report.compilerResources = { path: resources };
    runtime = join(resources, 'lib/darwin/libclang_rt.asan_osx_dynamic.dylib');
    const architectures = run('runtime-architecture', 'lipo', ['-archs', runtime]).stdout.trim().split(/\s+/);
    if (!architectures.includes('arm64')) throw new Error('ASan runtime lacks ARM64');
    // Child environment only; no signing, SIP or system environment changes.
    env.DYLD_INSERT_LIBRARIES = runtime;
    flags = ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-pthread', '-g', '-O1', '-fno-omit-frame-pointer',
      '-fsanitize=address', '-fPIC', '-fvisibility=hidden', '-DNAPI_VERSION=8', '-I', headers, '-bundle', '-undefined', 'dynamic_lookup'];
    report.compiler = { ...compilerInfo, flags };
    report.runtime = { path: runtime, sha256: hash(runtime) };
    for (const [name, source] of [['foundation', 'src/foundation.cc'], ['canary', 'canary.cc']]) {
      compile(`build-${name}`, [...flags, join(root, source), ...(name === 'foundation' ? ['profiles.cc', 'ipc.cc', 'ipc-darwin.cc', 'ipc-windows.cc', 'peer-process.cc'].map(name => join(root, 'src', name)) : []), '-o', join(dist, `${name}.node`)], 120_000);
    }
  }
  report.compiler = { ...compilerInfo, flags };
  report.runtime = { path: runtime, sha256: hash(runtime) };
  for (const name of readdirSync(dist).filter((name) => /\.(node|exe)$/.test(name))) report.binaries[name] = hash(join(dist, name));
  if (process.platform === 'darwin') {
    report.preloadInput = environmentEvidence(env);
    report.preloadComparisons = [];
    for (const mode of ['default', 'explicit']) {
      const observation = await stage(`preload-${mode}`, [join(sourceRoot, 'memory/preload-probe.mjs'),
        mode, join(dist, 'canary.node'), runtime, report.runtime.sha256], env, 30_000, true, true);
      requireSuccess(observation);
      const outcome = JSON.parse(observation.stdout);
      if (outcome.mode !== mode || outcome.ready !== true) throw new Error('Invalid preload observation');
      report.preloadComparisons.push(outcome);
      if (mode === 'default') {
        const diagnostic = detectionResult(observation);
        if (!diagnostic.stderr.includes('ERROR: Interceptors are not working.')) {
          requireCanary({ ...diagnostic, status: outcome.childStatus, signal: outcome.childSignal });
        }
      }
      if (mode === 'explicit') requireCanary({ ...detectionResult(observation),
        status: outcome.childStatus, signal: outcome.childSignal });
    }
  }
  let qualificationEnv = env;
  if (process.platform === 'darwin') {
    const configPath = join(output, 'preload-config.private');
    writeFileSync(configPath, JSON.stringify({ runtime, sha256: report.runtime.sha256 }), { flag: 'wx', mode: 0o600 });
    const moduleUrl = pathToFileURL(join(sourceRoot, 'memory/preload-entry.cjs')).href;
    qualificationEnv = selectPreloadEnvironment(env, moduleUrl, configPath);
    report.preloader = { moduleUrl, sha256: hash(join(sourceRoot, 'memory/preload-entry.cjs')),
      configSha256: hash(configPath), nodeOptions: qualificationEnv.NODE_OPTIONS };
  }
  await stage('empty-node-baseline', ['-e', 'process.exit(0)'], qualificationEnv);
  const canary = await stage('addon-detection-canary',
    ['-e', 'require(process.argv[1]).fault()', join(dist, 'canary.node')], qualificationEnv, 30_000, true);
  requireCanary(detectionResult(canary));
  const descendant = await stage('descendant-detection-canary',
    [join(sourceRoot, 'memory/child-canary.mjs'), join(dist, 'canary.node')], qualificationEnv, 30_000, true);
  requireSuccess(descendant); // Parent intentionally exits zero despite its child's failure.
  const childOutcome = JSON.parse(descendant.stdout);
  if (childOutcome.ready !== true) throw new Error('Descendant did not reach readiness');
  // Validate the diagnostic, while separately proving the ordinary stage gate rejects it.
  requireCanary({ ...detectionResult(descendant), status: childOutcome.childStatus, signal: childOutcome.childSignal });
  let rejected = false;
  try { requireNoReports(descendant.reports); } catch { rejected = true; }
  if (!rejected) throw new Error('Descendant sanitizer failure escaped stage gate');
  await stage('real-addon-load-close', ['--input-type=module', '-e',
    'const {openProcess}=await import(process.argv[1]);const p=openProcess(process.pid);if(p.snapshot().state!=="alive")throw Error("witness");p.close();',
    pathToFileURL(join(root, 'index.mjs')).href], qualificationEnv);
  await stage('foundation-suite', ['--test', join(root, 'test/foundation.test.mjs')], qualificationEnv, 240_000);
  await stage('ipc-native-suite', ['--test', join(root, 'test/ipc-native.test.mjs'), join(root, 'test/ipc-windows.test.mjs')],
    { ...qualificationEnv, KOM_NATIVE_FIXTURE_ADDON: 'foundation.node' }, 240_000);
  report.result = 'passed';
} catch (error) {
  report.failure = error instanceof Error ? error.message : 'Unknown diagnostic failure';
  process.exitCode = 1;
} finally {
  writeFileSync(join(output, 'manifest.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ result: report.result, evidence: output, failure: report.failure }));
}
