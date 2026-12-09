import type { OpaqueLease, VerifiedProfile } from './profiles-core.js';

export interface ExpectedServer { readonly pid: number; readonly birth: string }
export interface PeerFacts {
  readonly principal: string;
  readonly pid: number;
  readonly birth: string;
  readonly profileId: string;
}
export interface OperationOptions { readonly timeoutMs: number; readonly signal?: AbortSignal }
export interface ListenOptions extends OperationOptions { readonly admissionTimeoutMs: number }
export interface PeerWitness {
  readonly facts: Readonly<PeerFacts>;
  recheck(options: OperationOptions): Promise<'alive' | 'dead' | 'unknown'>;
}
export type TransportError = 'invalid-argument' | 'profile-closed' | 'profile-unsafe' |
  'lease-unheld' | 'endpoint-in-use' | 'peer-unverified' | 'unsupported-platform' |
  'resource-limit' | 'io-unavailable' | 'closed';
export type CloseReason = TransportError | 'eof' | 'cancelled' | 'timeout' |
  'truncated-frame' | 'eof-drain-timeout';
export interface NativeConnection {
  readonly state: 'open' | 'eof-draining' | 'closed';
  readonly closed: Promise<CloseReason>;
  readonly peer: PeerWitness;
  onReadable(callback: () => void): () => void;
  read(maxBytes: number, options: OperationOptions): Promise<Uint8Array | null>;
  write(bytes: Uint8Array, options: OperationOptions): Promise<void>;
  close(): Promise<'closed' | 'cleanup-pending'>;
}
export interface NativeListener {
  readonly closed: Promise<CloseReason>;
  accept(options: OperationOptions): Promise<NativeConnection>;
  close(): Promise<'closed' | 'cleanup-pending'>;
}
export interface PrivateIpc {
  listen(profile: VerifiedProfile, daemonLease: OpaqueLease, options: ListenOptions): Promise<NativeListener>;
  connect(profile: VerifiedProfile, expectedServer: ExpectedServer, options: OperationOptions): Promise<NativeConnection>;
}
