// Internal exact-addon contract. This module is not a package export. The native
// boundary validates every argument/receiver even when the facade is bypassed.
import type { NativeDirectory, OpaqueLease } from './profiles-core.js';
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
