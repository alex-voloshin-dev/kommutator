import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import * as z from "zod";
import { Message, Methods, OperationError, OutboxDispose, OutboxDisposeResult, OutboxDisposition, OutboxInspection, OutboxInspect } from "@kommutator/protocol";
import { LocalRecordSchema, type Registry } from "./registry.js";
import { RpcError } from "./errors.js";

export const DISPOSITION_LIMIT = 1024;
export const DISPOSITION_BYTES = 64 * 1024 * 1024;
const warning = "Local attempts stopped only. Prior remote commit remains possible; this is not delivery confirmation or permission to resend.";
const Observation = z.object({ operation_id: z.uuid(), owner: z.string(), session_id: z.string().max(64).nullable(),
  method: z.enum(["message.send", "receipt.mark"]), outbox_id: z.number().int(), created_at: z.number(), observed_at: z.number(),
  outcome: z.enum(["queued", "blocked", "confirmed"]), result: z.string().nullable(), error: z.string().nullable() }).strict();
const HistoricalOwner = z.tuple([z.string(), z.string(), z.string().nullable(), z.number().nullable(), z.string().nullable(), z.number().nullable(), z.number()]);
const Audit = z.object({ outbox_id: z.number(), request_id: z.uuid(), revision: z.string(), disposed_at: z.number(),
  reason: z.literal("work-reconciled"), reference: z.string(), actor: z.literal("local-cli"), observation_snapshot: z.string().nullable(), charged_bytes: z.number() });
function hash(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function serialized(value: unknown): string {
  // SQLite row field ordering is not part of the revision contract.
  if (value === undefined) return "null";
  const row = z.record(z.string(), z.unknown()).parse(value);
  return JSON.stringify(Object.keys(row).sort().map(key => [key, row[key]]));
}
function auditValue(row: z.infer<typeof Audit>) {
  return OutboxDisposition.parse({ state: "stopped", request_id: row.request_id, revision: row.revision,
    at: row.disposed_at, reason: row.reason, reference: row.reference, actor: row.actor });
}

/** Operator-only local audit, separate from session observation authority and hub replay. */
export class Dispositions {
  private readonly nonce = randomUUID();
  constructor(private readonly registry: Registry, private readonly busy: (id: number) => boolean, private readonly now: () => number) {}
  private audit(id: number) {
    const row = this.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE outbox_id=?").get(id);
    return row ? Audit.parse(row) : undefined;
  }
  private snapshot(id: number) {
    const entry = this.registry.outboxEntry(id);
    if (!entry) throw new RpcError(-32004, "retained outbox row not found");
    if (entry.local_key.length > 1024 || entry.method.length > 100 || entry.params.length > 1_048_576 || (entry.error?.length ?? 0) > 1_048_576) {
      throw new RpcError(-32602, "retained outbox row exceeds inspection bounds");
    }
    const owner = this.registry.db.prepare("SELECT record FROM sessions WHERE local_key=?").get(entry.local_key);
    const observation = this.registry.db.prepare("SELECT * FROM mutation_observations WHERE outbox_id=?").get(id);
    const audit = this.audit(id);
    const revision = hash(JSON.stringify(["kommutator-outbox-disposition-v1", this.nonce, serialized(entry), serialized(observation), serialized(owner), serialized(audit)]));
    return { entry, owner, observation, audit, revision };
  }
  private preview(snapshot: ReturnType<Dispositions["snapshot"]>) {
    const { entry, owner, observation, audit, revision } = snapshot;
    let reason: z.infer<typeof OutboxInspection>["ineligible_reason"] = null;
    let code: number | null = null;
    let replay: string | null = null;
    let storedSession: string | null = null;
    let currentSession: string | null = null;
    let operation: string | null = null;
    if (audit) reason = "disposed";
    else if (this.busy(entry.id)) reason = "in-flight";
    else if (entry.method !== "message.send" && entry.method !== "board.put") reason = "unsupported-method";
    else if (!entry.error || !/^RPC -?\d+:/.test(entry.error)) reason = "not-rpc-blocked";
    else if (!owner) reason = "missing-session";
    try {
      if (owner) {
        const raw = z.object({ record: z.string() }).parse(owner);
        currentSession = LocalRecordSchema.parse(JSON.parse(raw.record)).session.id ?? null;
      }
      if (entry.error) {
        const match = /^RPC (-?\d+):/.exec(entry.error);
        if (match) code = z.number().int().safe().parse(Number(match[1]));
      }
      const params: unknown = JSON.parse(entry.params);
      if (entry.method === "message.send") {
        // Historical Message relaxes only destination syntax; new-send admission stays strict.
        const parsed = Methods["message.send"].omit({ session_id: true }).extend({ message: Message, session_id: z.string().max(64).optional(), idempotency_key: z.uuid() }).strict().parse(params);
        replay = parsed.idempotency_key; storedSession = parsed.session_id ?? null;
      } else if (entry.method === "board.put") {
        const parsed = Methods["board.put"].omit({ session_id: true }).extend({ session_id: z.string().max(64).optional(), op_id: z.uuid() }).strict().parse(params);
        replay = parsed.op_id; storedSession = parsed.session_id ?? null;
      }
    } catch { reason ??= "malformed-record"; }
    if (observation) {
      try {
        const obs = Observation.parse(observation);
        operation = obs.operation_id;
        const ownerTuple = HistoricalOwner.parse(JSON.parse(obs.owner));
        const error = OperationError.parse(JSON.parse(obs.error ?? "null"));
        if (obs.outbox_id !== entry.id || obs.method !== entry.method || ownerTuple[0] !== entry.local_key ||
          obs.outcome !== "blocked" || obs.result !== null || error.category !== "hub-rpc" || error.code !== code) throw new Error("contradictory observation");
        storedSession ??= obs.session_id;
      } catch { reason ??= "contradictory-observation"; }
    }
    return OutboxInspection.parse({ id: entry.id, method: entry.method, created_at: entry.created_at, local_key: entry.local_key,
      current_session_id: currentSession, stored_session_id: storedSession, operation_id: operation,
      tracked: Boolean(observation), eligible: reason === null, ineligible_reason: reason, rejection_code: code,
      payload_digest: hash(entry.params), replay_digest: replay ? hash(replay) : null,
      revision, disposition: audit ? auditValue(audit) : null, warning });
  }
  inspect(value: unknown) {
    const parsed = OutboxInspect.safeParse(value);
    if (!parsed.success) throw new RpcError(-32602, "invalid outbox inspection arguments");
    return this.registry.transaction(() => this.preview(this.snapshot(parsed.data.id)));
  }
  dispose(value: unknown) {
    const parsed = OutboxDispose.safeParse(value);
    if (!parsed.success) throw new RpcError(-32602, "invalid outbox disposition arguments");
    const args = parsed.data;
    return this.registry.transaction(() => {
      const existing = this.registry.db.prepare("SELECT * FROM outbox_dispositions WHERE request_id=?").get(args.request_id);
      if (existing) {
        const row = Audit.parse(existing);
        if (row.outbox_id !== args.id || row.revision !== args.revision || row.reason !== args.reason || row.reference !== args.reference) {
          throw new RpcError(-32009, "disposition request ID already used with different arguments");
        }
        return OutboxDisposeResult.parse({ id: args.id, disposition: auditValue(row), replayed: true, warning });
      }
      const snapshot = this.snapshot(args.id);
      const preview = this.preview(snapshot);
      if (!preview.eligible) throw new RpcError(-32009, "outbox row is not eligible for disposition; inspect it again");
      if (!timingSafeEqual(Buffer.from(args.revision, "hex"), Buffer.from(snapshot.revision, "hex"))) {
        throw new RpcError(-32009, "outbox revision changed; inspect it again");
      }
      const at = this.now();
      const observation = snapshot.observation ? serialized(snapshot.observation) : null;
      const audit = { outbox_id: args.id, request_id: args.request_id, revision: args.revision, disposed_at: at,
        reason: args.reason, reference: args.reference, actor: "local-cli" as const, observation_snapshot: observation };
      const charged = Buffer.byteLength(JSON.stringify([serialized(snapshot.entry), audit]), "utf8");
      const totals = z.object({ count: z.number(), bytes: z.number() }).parse(this.registry.db.prepare(
        "SELECT COUNT(*) AS count, COALESCE(SUM(charged_bytes),0) AS bytes FROM outbox_dispositions").get());
      if (totals.count >= DISPOSITION_LIMIT || totals.bytes + charged > DISPOSITION_BYTES) throw new RpcError(-32022, "disposition audit capacity reached; retained work unchanged");
      this.registry.db.prepare("INSERT INTO outbox_dispositions VALUES(?,?,?,?,?,?,?,?,?)")
        .run(args.id, args.request_id, args.revision, at, args.reason, args.reference, "local-cli", observation, charged);
      return OutboxDisposeResult.parse({ id: args.id, disposition: auditValue({ ...audit, charged_bytes: charged }), replayed: false, warning });
    });
  }
}
