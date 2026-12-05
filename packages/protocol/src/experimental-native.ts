/** Reserved native-client contracts. No active method table or handler imports this entrypoint. */
import * as z from "zod";
import { IpcHello, PROTOCOL_VERSION } from "./hello.js";
import { Ident } from "./ident.js";
import { Session, SessionId } from "./schemas.js";

export const NATIVE_CANDIDATE = Object.freeze({ runtimeContract: 5, daemonSchema: 7, hubSchema: 9 });
export const SHARED_SOURCE_FEATURE = "shared-desktop-source-v1";
export const NATIVE_LIMITS = Object.freeze({
  challengeTtlMs: 5_000,
  connections: 256,
  pendingNativeOperations: 64,
  retainedSources: 128,
  credentialBytes: 4_096,
  processBirthCharacters: 256,
});
export const RECONNECT_CANDIDATE = Object.freeze({
  fastAttempts: 6,
  retryDelaySeconds: Object.freeze([[0, 0], [5, 10], [15, 30], [45, 90], [120, 240], [300, 600]] as const),
  stableCreditMs: 600_000,
  minimumOrderedPongs: 30,
  maximumPongGapMs: 40_000,
  halfOpenDelayMs: 3_600_000,
});
const Counter = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const Pid = z.number().int().positive().max(2_147_483_647);
const Uuid = z.uuid().regex(/^[a-f0-9-]+$/);
const Digest = z.string().regex(/^[a-f0-9]{64}$/);
const ProcessBirth = z.string().min(1).max(NATIVE_LIMITS.processBirthCharacters)
  .refine(value => !/[\u0000-\u001f\u007f]/u.test(value), "invalid process birth");
const ExplicitProject = z.string().min(1).max(300)
  .refine(value => value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value), "invalid explicit project");

/** Fresh initialization only. Migrated descriptors preserve their existing configured host. */
export const FreshNativeHostId = Ident.refine(value => /^[a-z0-9][a-z0-9_-]{0,29}-[a-f0-9]{32}$/.test(value),
  "invalid fresh host ID");

export const NativeProfileDescriptor = z.object({
  format: z.literal("native-profile-v1"),
  profile_id: Uuid,
  platform: z.enum(["win32", "darwin", "linux"]),
  environment: z.enum(["windows", "macos", "linux", "wsl"]),
  principal: z.string().min(1).max(256),
  directory_identity: z.string().min(1).max(512),
  host: Ident,
}).strict().refine(value => value.platform === "win32" ? value.environment === "windows"
  : value.platform === "darwin" ? value.environment === "macos"
    : value.environment === "linux" || value.environment === "wsl", "platform/environment mismatch");

export const NativeConversationHello = IpcHello.strict().extend({
  protocol_version: z.literal(PROTOCOL_VERSION),
  runtime_contract: z.literal(NATIVE_CANDIDATE.runtimeContract),
  pid: Pid,
  ppid: Pid.optional(),
});
export const SharedSourceHello = z.object({
  client: z.literal("shared-source"),
  protocol_version: z.literal(PROTOCOL_VERSION),
  runtime_contract: z.literal(NATIVE_CANDIDATE.runtimeContract),
  pid: Pid,
  profile_id: Uuid,
  source_id: Uuid,
}).strict();
export const NativeCandidateHello = z.union([NativeConversationHello, SharedSourceHello]);

export const SharedSourceChallenge = z.object({
  format: z.literal("kommutator-shared-source-v1"),
  nonce: Digest,
  connection_id: Uuid,
  daemon_boot_id: Uuid,
  profile_id: Uuid,
  source_id: Uuid,
  grant_epoch: Counter,
  source_revision: Counter,
  peer_pid: Pid,
  peer_birth: ProcessBirth,
}).strict();
export type SharedSourceChallenge = z.infer<typeof SharedSourceChallenge>;

/** UTF-8 encode this string before HMAC-SHA256. Parsing/serialization grants no authority. */
export function serializeSharedSourceChallenge(input: unknown): string {
  const value = SharedSourceChallenge.parse(input);
  return JSON.stringify([value.format, value.nonce, value.connection_id, value.daemon_boot_id,
    value.profile_id, value.source_id, value.grant_epoch, value.source_revision,
    value.peer_pid, value.peer_birth]);
}
export const SharedSourceProof = z.object({ nonce: Digest, proof: Digest }).strict();
export const SharedSourceState = z.enum(["prepared", "enabled", "revoked", "retired"]);

/** Nonsecret catalog projection. The secret key belongs only to protected daemon/credential storage. */
export const SharedSourceCatalogIdentity = z.object({
  format: z.literal("shared-source-v1"),
  profile_id: Uuid,
  source_id: Uuid,
  project_key: ExplicitProject,
  source_revision: Counter,
  grant_epoch: Counter,
  state: SharedSourceState,
}).strict();

export const NativeOperationOwner = z.discriminatedUnion("kind", [
  // Preserve the existing opaque JSON facts byte-for-byte; do not reinterpret legacy owners.
  z.object({ kind: z.literal("conversation-v1"), facts: z.string().min(1).max(8_192), session_id: SessionId.optional() }).strict(),
  z.object({ kind: z.literal("shared-source-v1"), profile_id: Uuid, source_id: Uuid, session_id: SessionId }).strict(),
]);

const SharedName = Ident.refine(value => value.startsWith("shared-") && value.length > "shared-".length,
  "shared source name requires shared- prefix");
export const NativePublicSession = z.union([
  Session.extend({ identity_scope: z.literal("session"), source_kind: z.never().optional() }).strict(),
  Session.omit({ vendor_session_id: true, cwd: true }).extend({
    vendor: z.literal("other"),
    name: SharedName,
    identity_scope: z.literal("shared-source"),
    source_kind: z.literal("claude-desktop"),
    project_key: ExplicitProject,
    wake: z.literal("off"),
    capability: z.literal("none"),
  }).strict(),
]);

export const NativeFailureCategory = z.enum([
  "native-profile-unavailable", "native-peer-unverified", "activation-required", "activation-blocked",
  "shared-source-unavailable", "shared-grant-invalid", "shared-challenge-expired", "shared-hub-incompatible",
  "retry-state-unavailable", "host-replacement-reported",
]);
export const NativeFailure = z.object({ category: NativeFailureCategory }).strict();
