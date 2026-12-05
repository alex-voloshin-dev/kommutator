import { createRequire } from 'node:module';
import { createPrivateIpc, type NativeIpcBinding } from './ipc-core.js';
export type { PrivateIpc, NativeConnection, NativeListener, ExpectedServer, PeerFacts,
  PeerWitness, OperationOptions, ListenOptions, TransportError, CloseReason } from './ipc-types.js';

if (process.versions.node !== '26.13.0') throw new Error('Native foundation requires Node 26.13.0');
const require = createRequire(import.meta.url);
const loaded: unknown = require('./foundation.node');
function hasIpc(value: unknown): value is { ipc: NativeIpcBinding } {
  return typeof value === 'object' && value !== null && 'ipc' in value &&
    typeof value.ipc === 'object' && value.ipc !== null && 'listen' in value.ipc &&
    typeof value.ipc.listen === 'function' && 'connect' in value.ipc && typeof value.ipc.connect === 'function';
}
if (!hasIpc(loaded)) throw new Error('Native IPC binding unavailable');
export const privateIpc = createPrivateIpc(loaded.ipc);
