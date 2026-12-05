// Test-only inheritance repair; does not load a runtime into the current process.
import { openSync, fstatSync, readSync, closeSync, constants } from 'node:fs';
import { isAbsolute } from 'node:path';
import { verifiedRuntime } from './preload-probe.mjs';

export function selectPreloadEnvironment(env, moduleUrl, configPath) {
  if (Object.hasOwn(env, 'NODE_OPTIONS') || Object.hasOwn(env, 'KOM_MEMORY_PRELOAD_CONFIG')) {
    throw new Error('Existing diagnostic preload options conflict');
  }
  const url = new URL(moduleUrl);
  if (url.protocol !== 'file:' || url.search || url.hash || /[\s"'\\]/.test(moduleUrl) ||
      !isAbsolute(configPath) || configPath.length > 4096 || /[\r\n\0]/.test(configPath)) {
    throw new Error('Invalid diagnostic preload location');
  }
  return { ...env, NODE_OPTIONS: `--import=${moduleUrl}`, KOM_MEMORY_PRELOAD_CONFIG: configPath };
}
export function restorePreload(env, config, platform = process.platform, verify = verifiedRuntime) {
  if (platform !== 'darwin') throw new Error('Runtime preload repair requires Darwin');
  if (!config || Object.keys(config).sort().join(',') !== 'runtime,sha256') throw new Error('Invalid preload config');
  verify(config.runtime, config.sha256);
  if (env.DYLD_INSERT_LIBRARIES !== undefined && env.DYLD_INSERT_LIBRARIES !== config.runtime) {
    throw new Error('Different runtime preload already present');
  }
  env.DYLD_INSERT_LIBRARIES = config.runtime;
}
export function readPreloadConfig(path) {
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
