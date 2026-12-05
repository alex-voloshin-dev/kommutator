import { randomBytes, randomUUID } from 'node:crypto';
import { FreshNativeHostId, NativeProfileDescriptor } from '../../../packages/protocol/dist/experimental-native.js';

export type Descriptor = Readonly<ReturnType<typeof NativeProfileDescriptor.parse>>;
export type Revision = string;
export type RecordKey = Readonly<{ namespace: string; key: string }>;
export type ReadResult = { kind: 'missing' } | { kind: 'busy' } |
  { kind: 'present'; revision: Revision; bytes: Uint8Array };
export type WriteResult = { kind: 'published'; revision: Revision } |
  { kind: 'conflict' } | { kind: 'busy' } | { kind: 'uncertain'; attemptedRevision: Revision };
export type LeasePurpose = 'bootstrap' | 'writer' | 'daemon';
export interface OpaqueLease { close(): void }
export type LeaseResult = { kind: 'held'; lease: OpaqueLease } | { kind: 'busy' } | { kind: 'unsafe' };
export interface Scope {
  readonly platform: Descriptor['platform'];
  readonly environment: Descriptor['environment'];
  readonly principal: string;
  readonly directoryIdentity: string;
  readonly canonicalDirectory: string;
}
export interface NativeDirectory {
  inspect(): Scope;
  close(): void;
  tryAcquire(purpose: LeasePurpose): LeaseResult;
  readRecord(namespace: string, key: string): ReadResult;
  replaceRecord(namespace: string, key: string, expected: Revision | null, bytes: Uint8Array): WriteResult;
  readDescriptor(): ReadResult;
  initializeDescriptor(bytes: Uint8Array): WriteResult;
}
export interface NativeProfiles { openDirectory(path: string): NativeDirectory }
export type OpenProfileOptions = { directory: string; mode: 'existing' } |
  { directory: string; mode: 'fresh'; hostPrefix?: string };
export type OpenProfileResult =
  | { kind: 'opened' | 'initialized'; profile: VerifiedProfile; descriptorRevision: Revision }
  | { kind: 'busy' } | { kind: 'conflict' } | { kind: 'uncertain'; attemptedRevision: Revision };
export type InitializationObservation =
  | { kind: 'observed-same' | 'observed-other'; descriptor: Descriptor; revision: Revision; durability: 'unknown' }
  | { kind: 'missing'; durability: 'unknown' } | { kind: 'busy' };

function fail(code: string): never { throw Object.assign(new Error(code), { code }); }
const handles = new WeakMap<ProfileHandle, NativeDirectory>();
const decoder = new TextDecoder('utf-8', { fatal: true });
const constructionToken = Symbol('verified-profile');

class ProfileHandle {
  #closed = false;
  readonly descriptor: Descriptor;
  readonly scope: Readonly<Scope>;
  constructor(token: typeof constructionToken, native: NativeDirectory, descriptor: Descriptor, scope: Scope) {
    if (token !== constructionToken) fail('invalid-receiver');
    this.descriptor = Object.freeze(descriptor);
    this.scope = Object.freeze({ ...scope });
    handles.set(this, native);
    Object.freeze(this);
  }
  close(): void {
    if (!(this instanceof ProfileHandle)) fail('invalid-receiver');
    if (this.#closed) return;
    const native = handles.get(this);
    if (!native) fail('invalid-receiver');
    native.close();
    handles.delete(this);
    this.#closed = true;
  }
}
export type VerifiedProfile = ProfileHandle;
function handle(profile: VerifiedProfile): NativeDirectory {
  if (!(profile instanceof ProfileHandle)) fail('invalid-receiver');
  const native = handles.get(profile);
  if (!native) fail('profile-closed');
  return native;
}
function validateRecord(record: RecordKey): void {
  if (!record || typeof record !== 'object' || Object.keys(record).some(key => key !== 'namespace' && key !== 'key') ||
      typeof record.namespace !== 'string' || typeof record.key !== 'string') fail('invalid-argument');
  // The native boundary independently enforces the name grammar and reserved leaves.
}
function validateOptions(options: OpenProfileOptions): void {
  if (!options || typeof options !== 'object' || typeof options.directory !== 'string' ||
      (options.mode !== 'existing' && options.mode !== 'fresh') ||
      Object.keys(options).some(key => key !== 'directory' && key !== 'mode' && (key !== 'hostPrefix' || options.mode !== 'fresh')) ||
      ('hostPrefix' in options && (typeof options.hostPrefix !== 'string' || options.hostPrefix.length > 1024))) fail('invalid-argument');
}
function decode(bytes: Uint8Array, scope: Scope): Descriptor {
  try {
    const value: unknown = JSON.parse(decoder.decode(bytes));
    const descriptor = NativeProfileDescriptor.parse(value);
    if (descriptor.platform !== scope.platform || descriptor.environment !== scope.environment ||
        descriptor.principal !== scope.principal || descriptor.directory_identity !== scope.directoryIdentity) fail('invalid-record');
    return Object.freeze(descriptor);
  } catch { return fail('invalid-record'); }
}
function freshDescriptor(scope: Scope, rawPrefix: string): Descriptor {
  const prefix = rawPrefix.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 30) || 'kommutator';
  const host = FreshNativeHostId.parse(`${prefix}-${randomBytes(16).toString('hex')}`);
  return Object.freeze(NativeProfileDescriptor.parse({
    format: 'native-profile-v1', profile_id: randomUUID(), platform: scope.platform,
    environment: scope.environment, principal: scope.principal, directory_identity: scope.directoryIdentity, host,
  }));
}

export interface PlatformServices {
  readonly profile: {
    openVerified(options: OpenProfileOptions): OpenProfileResult;
    inspectInitialization(directory: string, attemptedRevision: Revision): InitializationObservation;
  };
  readonly lease: { tryAcquire(profile: VerifiedProfile, purpose: LeasePurpose): LeaseResult };
  readonly files: {
    readPrivate(profile: VerifiedProfile, record: RecordKey): ReadResult;
    replaceCAS(profile: VerifiedProfile, record: RecordKey, expected: Revision | null, bytes: Uint8Array): WriteResult;
  };
}

// Internal construction seam for the separately compiled fault-injection addon. The package
// entrypoint exports only the production instance, not this factory or native handles.
export function createPlatformServices(native: NativeProfiles): PlatformServices {
  return Object.freeze({
    profile: Object.freeze({
      openVerified(options: OpenProfileOptions): OpenProfileResult {
        validateOptions(options);
        const directory = native.openDirectory(options.directory);
        let transferred = false;
        let uncertainRevision: Revision | undefined;
        try {
          const scope = directory.inspect();
          const existing = directory.readDescriptor();
          if (existing.kind === 'busy') return existing;
          if (existing.kind === 'present') {
            const profile = new ProfileHandle(constructionToken, directory, decode(existing.bytes, scope), scope);
            transferred = true;
            return { kind: 'opened', profile, descriptorRevision: existing.revision };
          }
          if (options.mode === 'existing') fail('invalid-record');
          const candidate = freshDescriptor(scope, options.hostPrefix ?? 'kommutator');
          const created = directory.initializeDescriptor(new TextEncoder().encode(JSON.stringify(candidate)));
          if (created.kind === 'uncertain') { uncertainRevision = created.attemptedRevision; return created; }
          if (created.kind === 'busy') return created;
          if (created.kind === 'conflict') {
            const winner = directory.readDescriptor();
            if (winner.kind === 'busy') return winner;
            if (winner.kind === 'missing') return { kind: 'conflict' };
            const profile = new ProfileHandle(constructionToken, directory, decode(winner.bytes, scope), scope);
            transferred = true;
            return { kind: 'opened', profile, descriptorRevision: winner.revision };
          }
          try {
            const profile = new ProfileHandle(constructionToken, directory, candidate, directory.inspect());
            transferred = true;
            return { kind: 'initialized', profile, descriptorRevision: created.revision };
          } catch {
            uncertainRevision = created.revision;
            return { kind: 'uncertain', attemptedRevision: created.revision };
          }
        } finally {
          if (!transferred) {
            try { directory.close(); }
            catch (error) { if (uncertainRevision === undefined) throw error; }
          }
        }
      },
      inspectInitialization(directoryPath: string, attemptedRevision: Revision): InitializationObservation {
        if (typeof attemptedRevision !== 'string' || !/^[a-f0-9]{32}$/.test(attemptedRevision)) fail('invalid-argument');
        const directory = native.openDirectory(directoryPath);
        try {
          const scope = directory.inspect();
          const observation = directory.readDescriptor();
          if (observation.kind === 'busy') return observation;
          if (observation.kind === 'missing') return { kind: 'missing', durability: 'unknown' };
          return {
            kind: observation.revision === attemptedRevision ? 'observed-same' : 'observed-other',
            descriptor: decode(observation.bytes, scope), revision: observation.revision, durability: 'unknown',
          };
        } finally { directory.close(); }
      },
    }),
    lease: Object.freeze({ tryAcquire(profile: VerifiedProfile, purpose: LeasePurpose): LeaseResult {
      return handle(profile).tryAcquire(purpose);
    } }),
    files: Object.freeze({
      readPrivate(profile: VerifiedProfile, record: RecordKey): ReadResult {
        validateRecord(record);
        return handle(profile).readRecord(record.namespace, record.key);
      },
      replaceCAS(profile: VerifiedProfile, record: RecordKey, expected: Revision | null, bytes: Uint8Array): WriteResult {
        validateRecord(record);
        return handle(profile).replaceRecord(record.namespace, record.key, expected, bytes);
      },
    }),
  });
}
