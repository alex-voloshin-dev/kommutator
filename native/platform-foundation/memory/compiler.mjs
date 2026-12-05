import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';

// Driver spelling is semantic (clang++ versus clang); resolve only for provenance.
export function compilerIdentity(invokedPath, resolveBinary = realpathSync,
  hashBinary = path => createHash('sha256').update(readFileSync(path)).digest('hex')) {
  if (typeof invokedPath !== 'string' || !isAbsolute(invokedPath) || /[\r\n\0]/.test(invokedPath)) {
    throw new Error('Expected one absolute compiler driver path');
  }
  const resolvedPath = resolveBinary(invokedPath);
  return { path: invokedPath, resolvedPath, sha256: hashBinary(resolvedPath) };
}

// A comparison may observe an ordinary compiler rejection, never an incomplete command.
export function requireCompilerObservation(result) {
  if (result.error !== null || result.signal !== null || !Number.isInteger(result.status) ||
      result.status < 0 || result.status > 255) {
    throw new Error('Compiler comparison did not complete normally');
  }
}

// Fixed selection, independent of probe outcomes or CXX/PATH. Discovery uses the same SDK.
export function darwinCompilerInvocation() {
  return {
    command: '/usr/bin/xcrun',
    args: ['--sdk', 'macosx', 'clang++'],
    discoveryArgs: ['--sdk', 'macosx', '--find', 'clang++'],
  };
}

export function runDarwinCompiler(run, label, args, env, timeout = 30_000) {
  const invocation = darwinCompilerInvocation();
  return run(label, invocation.command, [...invocation.args, ...args], env, timeout);
}
