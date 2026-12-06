import { createRequire } from 'node:module';
import { createRuntimeRead, type NativeRuntimeReadBinding } from './runtime-core.js';
export type { RuntimeReadOptions, SelectionResult } from './runtime-core.js';

if (process.versions.node !== '26.13.0') throw new Error('Native foundation requires Node 26.13.0');
const require = createRequire(import.meta.url);
const loaded: unknown = require('./foundation.node');
function hasRuntimeRead(value: unknown): value is { runtimeRead: NativeRuntimeReadBinding } {
  return typeof value === 'object' && value !== null && 'runtimeRead' in value &&
    typeof value.runtimeRead === 'object' && value.runtimeRead !== null &&
    'readSelection' in value.runtimeRead && typeof value.runtimeRead.readSelection === 'function';
}
if (!hasRuntimeRead(loaded)) throw new Error('Native runtime read binding unavailable');
export const privateRuntimeRead = createRuntimeRead(loaded.runtimeRead);
