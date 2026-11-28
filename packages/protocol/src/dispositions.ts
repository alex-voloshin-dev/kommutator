import * as z from "zod";

const Id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const Digest = z.string().regex(/^[a-f0-9]{64}$/);
export const OutboxInspect = z.object({ id: Id }).strict();
export const OutboxDispose = OutboxInspect.extend({
  revision: Digest, request_id: z.uuid(), reason: z.literal("work-reconciled"),
  reference: z.string().min(1).max(256).regex(/^[\x20-\x7e]+$/),
}).strict();
export const OutboxDisposition = z.object({
  state: z.literal("stopped"), request_id: z.uuid(), revision: Digest,
  at: z.number().int().nonnegative(), reason: z.literal("work-reconciled"),
  reference: OutboxDispose.shape.reference, actor: z.literal("local-cli"),
}).strict();
export const OutboxInspection = z.object({
  id: Id, method: z.string().max(100), created_at: z.number(), local_key: z.string().max(1024),
  current_session_id: z.string().max(64).nullable(), stored_session_id: z.string().max(64).nullable(),
  operation_id: z.uuid().nullable(), tracked: z.boolean(), eligible: z.boolean(),
  ineligible_reason: z.enum(["disposed", "in-flight", "unsupported-method", "not-rpc-blocked", "missing-session", "malformed-record", "contradictory-observation"]).nullable(),
  rejection_code: z.number().int().nullable(), payload_digest: Digest, replay_digest: Digest.nullable(),
  revision: Digest, disposition: OutboxDisposition.nullable(), warning: z.string(),
}).strict();
export const OutboxDisposeResult = z.object({ id: Id, disposition: OutboxDisposition, replayed: z.boolean(), warning: z.string() }).strict();
