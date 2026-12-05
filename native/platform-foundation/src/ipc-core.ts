// Internal exact-addon contract. This module is not a package export. The native
// boundary validates every argument/receiver even when the facade is bypassed.
import type { NativeDirectory, OpaqueLease, VerifiedProfile } from './profiles-core.js';
import type { CloseReason, PeerFacts } from './ipc-types.js';

export interface NativeTicket<T> {
  readonly promise: Promise<T>;
  cancel(): void;
}
export interface NativeFrameWriter {
  // acquireWriter fixes the whole-frame deadline. This timeout is remaining time,
  // and can shorten but can never extend that native deadline.
  write(bytes: Uint8Array, timeoutMs: number): NativeTicket<void>;
  finish(): void;
  cancel(): void;
}
export interface NativeByteConnection {
  readonly state: 'open' | 'eof-draining' | 'closed';
  readonly closed: Promise<CloseReason>;
  readonly facts: Readonly<PeerFacts>;
  read(maxBytes: number, timeoutMs: number): NativeTicket<Uint8Array | null>;
  write(bytes: Uint8Array, timeoutMs: number): NativeTicket<void>;
  recheck(timeoutMs: number): NativeTicket<'alive' | 'dead' | 'unknown'>;
  close(): Promise<'closed' | 'cleanup-pending'>;
  // Null unregisters. A second non-null subscriber is resource-limit. Exceptions
  // from either callback are contained and hard-close this connection.
  setReadable(callback: (() => void) | null): void;
  onEof(callback: (() => void) | null): void;
  // One adoption, before any read; native read delivery then transfers its byte
  // credit to the facade, reserving the JS copy before releasing native storage.
  adoptFraming(): void;
  acknowledgeEof(reason: 'eof' | 'truncated-frame'): void;
  fail(reason: CloseReason): void;
  // Atomic state/generation claim, transport admission only. Never source/session
  // authority or permission to dispatch application RPC before ipc.hello.
  claimRequest(): boolean;
  // Only facade credits are releasable here. Integer 1..2 MiB; no native/kernel
  // credits can be released by JS. Outbound copies reserve before allocation.
  reserveBytes(direction: 'in' | 'out', bytes: number): void;
  releaseBytes(direction: 'in' | 'out', bytes: number): void;
  // Expected total includes the final newline, 1..1048577 bytes. Single owner
  // across all wrappers; ordinary write fails while owned. The native writer
  // counts successful bytes and finish requires exactly the expected total.
  acquireWriter(bytes: number, timeoutMs: number): NativeFrameWriter;
}
export interface NativeByteListener {
  readonly closed: Promise<CloseReason>;
  accept(timeoutMs: number): NativeTicket<NativeByteConnection>;
  close(): Promise<'closed' | 'cleanup-pending'>;
}
export interface NativeIpcBinding {
  listen(profile: NativeDirectory, lease: OpaqueLease, timeoutMs: number,
    admissionTimeoutMs: number): NativeTicket<NativeByteListener>;
  connect(profile: NativeDirectory, pid: number, birth: string,
    timeoutMs: number): NativeTicket<NativeByteConnection>;
}

import { nativeProfileFor } from './profile-access.js';
import type { ExpectedServer, ListenOptions, NativeConnection, NativeListener,
  OperationOptions, PrivateIpc } from './ipc-types.js';

const codes = new Set(['invalid-argument', 'invalid-receiver', 'profile-closed', 'profile-unsafe',
  'lease-unheld', 'endpoint-in-use', 'peer-unverified', 'unsupported-platform', 'resource-limit',
  'io-unavailable', 'closed', 'eof', 'cancelled', 'timeout', 'truncated-frame', 'eof-drain-timeout']);
export function ipcError(code: string): Error & { code: string } {
  return Object.assign(new Error(codes.has(code) ? code : 'io-unavailable'), {
    code: codes.has(code) ? code : 'io-unavailable',
  });
}
function safeError(value: unknown): Error {
  try {
    if (value instanceof Error && 'code' in value && typeof value.code === 'string') return ipcError(value.code);
  } catch { /* A foreign thrown value cannot provide diagnostics. */ }
  return ipcError('io-unavailable');
}
export function exactObject(value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw ipcError('invalid-argument');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some(key => typeof key !== 'string' ||
        !required.includes(key) && !optional.includes(key)) ||
        required.some(key => !Object.hasOwn(descriptors, key)) ||
        Object.values(descriptors).some(d => !Object.hasOwn(d, 'value'))) throw ipcError('invalid-argument');
    return Object.fromEntries(Object.entries(descriptors).map(([key, d]) => [key, d.value]));
  } catch { throw ipcError('invalid-argument'); }
}
const abortedGetter = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')?.get;
export function signalAborted(signal?: AbortSignal): boolean {
  return signal !== undefined && abortedGetter?.call(signal) === true;
}
export function addAbort(signal: AbortSignal | undefined, listener: () => void): void {
  if (signal) EventTarget.prototype.addEventListener.call(signal, 'abort', listener, { once: true });
}
export function removeAbort(signal: AbortSignal | undefined, listener: () => void): void {
  if (signal) EventTarget.prototype.removeEventListener.call(signal, 'abort', listener);
}
export function checkedOptions(value: unknown, listen = false): OperationOptions & { admissionTimeoutMs?: number } {
  const object = exactObject(value, listen ? ['timeoutMs', 'admissionTimeoutMs'] : ['timeoutMs'], ['signal']);
  const timeout = object.timeoutMs;
  if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > 5000) throw ipcError('invalid-argument');
  const admission = object.admissionTimeoutMs;
  if (listen && (typeof admission !== 'number' || !Number.isInteger(admission) || admission < 1 || admission > 5000)) throw ipcError('invalid-argument');
  if (Object.hasOwn(object, 'signal')) {
    try { if (!abortedGetter || typeof abortedGetter.call(object.signal) !== 'boolean') throw ipcError('invalid-argument'); }
    catch { throw ipcError('invalid-argument'); }
  }
  const result: OperationOptions & { admissionTimeoutMs?: number } = {
    timeoutMs: timeout,
    ...(Object.hasOwn(object, 'signal') ? { signal: object.signal as AbortSignal } : {}),
    ...(listen ? { admissionTimeoutMs: admission as number } : {}),
  };
  if (signalAborted(result.signal)) throw ipcError('cancelled');
  return result;
}
function expected(value: ExpectedServer): ExpectedServer {
  const object = exactObject(value, ['pid', 'birth']);
  if (typeof object.pid !== 'number' || !Number.isInteger(object.pid) || object.pid < 1 || object.pid > 2147483647 ||
      typeof object.birth !== 'string' || object.birth.length > 256) throw ipcError('invalid-argument');
  const windows = /^windows-filetime-v1:([1-9][0-9]{0,19})$/.exec(object.birth);
  const darwin = /^darwin-v1:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:(0|[1-9][0-9]{0,19}):(0|[1-9][0-9]{0,5})$/.exec(object.birth);
  if ((!windows && !darwin) || BigInt(windows?.[1] ?? darwin?.[1] ?? '0') > 18446744073709551615n) throw ipcError('invalid-argument');
  return { pid: object.pid, birth: object.birth };
}
export async function runTicket<T>(options: OperationOptions, start: () => NativeTicket<T>, discard?: (value: T) => void): Promise<T> {
  if (signalAborted(options.signal)) throw ipcError('cancelled');
  let ticket: NativeTicket<T>;
  try { ticket = start(); } catch (error) { throw safeError(error); }
  let cancelled = false;
  const abort = () => { cancelled = true; try { ticket.cancel(); } catch { /* Native cancellation cannot expose foreign errors. */ } };
  addAbort(options.signal, abort);
  if (signalAborted(options.signal)) abort();
  try {
    const result = await ticket.promise;
    if (cancelled) { discard?.(result); throw ipcError('cancelled'); }
    return result;
  } catch (error) { throw cancelled ? ipcError('cancelled') : safeError(error); }
  finally { removeAbort(options.signal, abort); }
}
interface ConnectionState { raw: NativeByteConnection; framed: boolean; read: boolean; write: boolean; subscriber: boolean }
const connections = new WeakMap<NativeConnection, ConnectionState>();
function connectionState(value: NativeConnection): ConnectionState {
  const state = connections.get(value);
  if (!state) throw ipcError('invalid-receiver');
  return state;
}
function wrapConnection(raw: NativeByteConnection): NativeConnection {
  const peer = Object.freeze({
    facts: Object.freeze({ ...raw.facts }),
    async recheck(this: unknown, options: OperationOptions) {
      if (this !== peer) throw ipcError('invalid-receiver');
      const checked = checkedOptions(options);
      return runTicket(checked, () => raw.recheck(checked.timeoutMs));
    },
  });
  const result: NativeConnection = Object.freeze({
    get state() { return connectionState(this).raw.state; },
    get closed() { return connectionState(this).raw.closed; },
    get peer() { connectionState(this); return peer; },
    onReadable(this: NativeConnection, callback: () => void) {
      const state = connectionState(this);
      if (typeof callback !== 'function') throw ipcError('invalid-argument');
      if (state.framed || state.subscriber) throw ipcError('resource-limit');
      state.subscriber = true;
      try { raw.setReadable(() => { try { callback(); } catch { raw.fail('io-unavailable'); } }); }
      catch (error) { state.subscriber = false; throw safeError(error); }
      let removed = false;
      return () => { if (!removed) { removed = true; state.subscriber = false; raw.setReadable(null); } };
    },
    async read(this: NativeConnection, maxBytes: number, options: OperationOptions) {
      const state = connectionState(this); const checked = checkedOptions(options);
      if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > 16384) throw ipcError('invalid-argument');
      if (state.read || state.framed) throw ipcError('resource-limit');
      state.read = true;
      try { return await runTicket(checked, () => raw.read(maxBytes, checked.timeoutMs)); }
      finally { state.read = false; }
    },
    async write(this: NativeConnection, bytes: Uint8Array, options: OperationOptions) {
      const state = connectionState(this); const checked = checkedOptions(options);
      if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 16384 || bytes.buffer instanceof SharedArrayBuffer) throw ipcError('invalid-argument');
      if (state.write || state.framed) throw ipcError('resource-limit');
      state.write = true;
      try { return await runTicket(checked, () => raw.write(bytes, checked.timeoutMs)); }
      finally { state.write = false; }
    },
    close(this: NativeConnection) { return connectionState(this).raw.close(); },
  });
  connections.set(result, { raw, framed: false, read: false, write: false, subscriber: false });
  return result;
}
function wrapListener(raw: NativeByteListener): NativeListener {
  let accepting = false;
  const result: NativeListener = Object.freeze({
    get closed() { if (this !== result) throw ipcError('invalid-receiver'); return raw.closed; },
    async accept(this: NativeListener, options: OperationOptions) {
      if (this !== result) throw ipcError('invalid-receiver');
      const checked = checkedOptions(options);
      if (accepting) throw ipcError('resource-limit');
      accepting = true;
      try { return wrapConnection(await runTicket(checked, () => raw.accept(checked.timeoutMs), value => { void value.close().catch(() => {}); })); }
      finally { accepting = false; }
    },
    close(this: NativeListener) { if (this !== result) throw ipcError('invalid-receiver'); return raw.close(); },
  });
  return result;
}
export function createPrivateIpc(binding: NativeIpcBinding): PrivateIpc {
  const result: PrivateIpc = Object.freeze({
    async listen(this: PrivateIpc, profile: VerifiedProfile, lease: OpaqueLease, options: ListenOptions) {
      if (this !== result) throw ipcError('invalid-receiver');
      const checked = checkedOptions(options, true);
      const native = nativeProfileFor(profile);
      return wrapListener(await runTicket(checked, () => binding.listen(native, lease, checked.timeoutMs, checked.admissionTimeoutMs as number), value => { void value.close().catch(() => {}); }));
    },
    async connect(this: PrivateIpc, profile: VerifiedProfile, server: ExpectedServer, options: OperationOptions) {
      if (this !== result) throw ipcError('invalid-receiver');
      const checked = checkedOptions(options); const target = expected(server); const native = nativeProfileFor(profile);
      return wrapConnection(await runTicket(checked, () => binding.connect(native, target.pid, target.birth, checked.timeoutMs), value => { void value.close().catch(() => {}); }));
    },
  });
  return result;
}
// Narrow wrapper is available only to the dormant framing module. It contains no
// native object, OS handle, profile accessor or public package capability.
export type FramingAccess = Omit<NativeByteConnection, 'facts' | 'write' | 'recheck' | 'adoptFraming'>;
export function adoptFramingConnection<T>(connection: NativeConnection, consumerFactory: (access: FramingAccess) => T): T {
  const state = connectionState(connection);
  if (state.framed || state.read || state.write || state.subscriber) throw ipcError('resource-limit');
  if (typeof consumerFactory !== 'function') throw ipcError('invalid-argument');
  state.raw.adoptFraming(); state.framed = true;
  const raw = state.raw;
  const access: FramingAccess = Object.freeze({
    get state() { return raw.state; }, get closed() { return raw.closed; },
    read: (bytes: number, timeout: number) => raw.read(bytes, timeout),
    close: () => raw.close(), setReadable: (callback: (() => void) | null) => raw.setReadable(callback),
    onEof: (callback: (() => void) | null) => raw.onEof(callback),
    acknowledgeEof: (reason: 'eof' | 'truncated-frame') => raw.acknowledgeEof(reason),
    fail: (reason: CloseReason) => raw.fail(reason), claimRequest: () => raw.claimRequest(),
    reserveBytes: (direction: 'in' | 'out', bytes: number) => raw.reserveBytes(direction, bytes),
    releaseBytes: (direction: 'in' | 'out', bytes: number) => raw.releaseBytes(direction, bytes),
    acquireWriter: (bytes: number, timeout: number) => raw.acquireWriter(bytes, timeout),
  });
  try { return consumerFactory(access); }
  catch (error) { raw.fail('io-unavailable'); throw safeError(error); }
}
