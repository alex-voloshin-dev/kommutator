// Test-only inheritance repair; does not load a runtime into the current process.
'use strict';
const { openSync, fstatSync, readSync, closeSync, constants } = require('node:fs');
const { createHash } = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { isAbsolute } = require('node:path');
function verifiedRuntime(path, expectedHash) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096 || /[:\r\n\0]/.test(path) ||
      !/^[a-f0-9]{64}$/.test(expectedHash)) throw new Error('Invalid runtime provenance');
  const fd = openSync(path, 'r');
  try {
    const initial = fstatSync(fd);
    const size = initial.size;
    if (size <= 0 || size > 64 * 1024 * 1024 || !initial.isFile()) throw new Error('Runtime exceeds diagnostic bound');
    const bytes = Buffer.alloc(size + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null);
      if (count === 0) break;
      used += count;
    }
    if (used !== size || fstatSync(fd).size !== size ||
        createHash('sha256').update(bytes.subarray(0, used)).digest('hex') !== expectedHash) {
      throw new Error('Runtime hash mismatch');
    }
  } finally { closeSync(fd); }
  return path;
}


function selectPreloadEnvironment(env, moduleUrl, configPath) {
  if (Object.hasOwn(env, 'NODE_OPTIONS') || Object.hasOwn(env, 'KOM_MEMORY_PRELOAD_CONFIG')) {
    throw new Error('Existing diagnostic preload options conflict');
  }
  const url = new URL(moduleUrl);
  if (url.protocol !== 'file:' || url.search || url.hash || /%5c/i.test(moduleUrl) || /[\s"'\\]/.test(moduleUrl) ||
      !isAbsolute(configPath) || configPath.length > 4096 || /[\r\n\0]/.test(configPath)) {
    throw new Error('Invalid diagnostic preload location');
  }
  const filename = fileURLToPath(url);
  const optionPath = process.platform === 'win32' ? filename.replaceAll('\\', '/') : filename;
  if (!isAbsolute(filename) || filename.length > 4096 || /[\x00-\x1f\x7f"'\\]/.test(optionPath)) {
    throw new Error('Invalid diagnostic require path');
  }
  return { ...env, NODE_OPTIONS: `--require=${JSON.stringify(optionPath)}`, KOM_MEMORY_PRELOAD_CONFIG: configPath };
}
function restorePreload(env, config, platform = process.platform, verify = verifiedRuntime) {
  if (platform !== 'darwin') throw new Error('Runtime preload repair requires Darwin');
  if (!config || Object.keys(config).sort().join(',') !== 'runtime,sha256') throw new Error('Invalid preload config');
  verify(config.runtime, config.sha256);
  if (env.DYLD_INSERT_LIBRARIES !== undefined && env.DYLD_INSERT_LIBRARIES !== config.runtime) {
    throw new Error('Different runtime preload already present');
  }
  env.DYLD_INSERT_LIBRARIES = config.runtime;
}
function readPreloadConfig(path) {
  if (process.platform !== 'darwin') throw new Error('Runtime preload config requires Darwin');
  if (!isAbsolute(path) || path.length > 4096) throw new Error('Invalid preload config path');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o600 ||
        stat.size < 1 || stat.size > 8192) throw new Error('Unsafe preload config');
    const bytes = Buffer.alloc(stat.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const n = readSync(fd, bytes, used, bytes.length - used, null);
      if (!n) break;
      used += n;
    }
    if (used !== stat.size) throw new Error('Changed preload config');
    return JSON.parse(bytes.subarray(0, used).toString('utf8'));
  } finally { closeSync(fd); }
}

module.exports = { verifiedRuntime, selectPreloadEnvironment, restorePreload, readPreloadConfig };
