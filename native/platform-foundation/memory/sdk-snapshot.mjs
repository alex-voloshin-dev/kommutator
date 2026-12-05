import { accessSync, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { delimiter, isAbsolute, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { execute, requireSuccess } from './control.mjs';
import { compilerIdentity, requireCompilerObservation } from './compiler.mjs';

export function ordinaryDriver(env) {
  const command = env.CXX ?? 'c++';
  if (typeof command !== 'string' || !command || command.length > 4096 || /[\r\n\0]/.test(command)) {
    throw new Error('Invalid ordinary compiler command');
  }
  if (isAbsolute(command)) return compilerIdentity(command);
  if (command.includes('/') || command.startsWith('-')) throw new Error('Unsupported relative compiler path');
  const path = env.PATH ?? '';
  if (path.length > 65536) throw new Error('Compiler PATH exceeds diagnostic bound');
  const directories = path.split(delimiter);
  if (directories.length > 128 || directories.some(p => !isAbsolute(p) || p.length > 4096)) {
    throw new Error('Unsupported compiler PATH');
  }
  for (const directory of directories) {
    const candidate = join(directory, command);
    try { accessSync(candidate, constants.X_OK); } catch { continue; }
    return compilerIdentity(candidate);
  }
  throw new Error('Ordinary compiler not found');
}
export function compilerEnvironment(env) {
  return Object.fromEntries(['CXX', 'SDKROOT', 'DEVELOPER_DIR', 'CPATH', 'CPLUS_INCLUDE_PATH', 'LIBRARY_PATH', 'MACOSX_DEPLOYMENT_TARGET'].map(key => {
    const value = env[key];
    if (value !== undefined && (typeof value !== 'string' || value.length > 4096)) throw new Error('Compiler environment exceeds diagnostic bound');
    // Values may contain private paths; retain presence and equality evidence, not full env.
    return [key, value === undefined ? { present: false } : {
      present: true, length: value.length, sha256: createHash('sha256').update(value).digest('hex'),
    }];
  }));
}
export function sdkSnapshot({ selectedDriver, defaultDriver, probe, isolatedCwd, foundationCwd, env,
  record, invoke = execute, now = () => performance.now() }) {
  const deadline = now() + 150_000;
  const flags = ['-std=c++17', '-v', '-fsyntax-only', probe];
  const commands = [
    ['developer-directory', '/usr/bin/xcode-select', ['-p'], isolatedCwd, false],
    ['sdk-path', '/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-path'], isolatedCwd, false],
    ['sdk-version', '/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-version'], isolatedCwd, false],
    ['sdk-build-version', '/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-build-version'], isolatedCwd, false],
    ['sdk-driver', '/usr/bin/xcrun', ['--sdk', 'macosx', '--find', 'clang++'], isolatedCwd, false],
    ['direct-isolated', selectedDriver, flags, isolatedCwd, true],
    ['ordinary-isolated', defaultDriver, flags, isolatedCwd, true],
    ['wrapper-isolated', '/usr/bin/xcrun', ['--sdk', 'macosx', 'clang++', ...flags], isolatedCwd, true],
    ['direct-foundation', selectedDriver, flags, foundationCwd, true],
    ['ordinary-foundation', defaultDriver, flags, foundationCwd, true],
  ];
  const results = [];
  for (const [label, command, args, cwd, comparison] of commands) {
    const remaining = deadline - now();
    if (remaining <= 0) throw new Error('SDK snapshot deadline exceeded');
    const timeout = Math.max(1, Math.min(10_000, Math.ceil(remaining)));
    const result = invoke(command, args, { cwd, env, timeout, maxBytes: 65536 });
    record({ label, command, args, cwd, timeout, comparison, result });
    if (now() >= deadline) throw new Error('SDK snapshot deadline exceeded');
    requireCompilerObservation(result);
    if (!comparison) {
      requireSuccess(result);
      const value = result.stdout.trim();
      if (!value || value.length > 4096 || /[\r\n\0]/.test(value)) throw new Error('Missing or invalid SDK discovery evidence');
    }
    results.push({ label, status: result.status });
  }
  return results;
}
