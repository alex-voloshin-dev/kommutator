// Result shapes for the methods whose answers clients depend on (DESIGN.md §7).
import * as z from "zod";
import { MessageHeader } from "./headers.js";
import { BoardEntry, BoardKey, LIMITS, Notifications, RESYNC_PAGE_COUNT, MessageId, ReceiptState, SharedSourceSession, Session, SessionId, StoredMessage, TopicName } from "./schemas.js";
import { Ident } from "./ident.js";

export const RegisteredSharedSession = SharedSourceSession.extend({ vendor_session_id: z.never().optional(), cwd: z.never().optional(), id: SessionId, handle: z.string().min(3).max(127) })
  .refine(value => value.handle === `${value.name}@${value.host}`, "handle does not match identity");
export const RegisteredOrdinarySession = Session.extend({ id: SessionId, handle: z.string().min(3).max(127), identity_scope: z.literal("session").default("session"), source_kind: z.never().optional() });
export const RegisteredSession = z.union([
  RegisteredOrdinarySession,
  RegisteredSharedSession,
]);
const Ok = z.object({ ok: z.literal(true) });

export const Results = {
  "hello": z.object({ host: Ident, protocol_version: z.number().int(), capabilities: z.array(z.string().min(1).max(64)).max(32).optional() }),
  "session.shared.upsert": z.object({ session: RegisteredSharedSession, replayed: z.boolean() }),
  "session.upsert": z.object({ session: RegisteredOrdinarySession, replayed: z.boolean() }),
  "session.heartbeat": Ok,
  "session.gone": Ok,
  "session.list": z.object({ sessions: z.array(RegisteredSession) }),
  "topic.join": Ok.extend({ created: z.boolean(), joined: z.boolean() }),
  "topic.leave": Ok,
  "topic.list": z.object({ topics: z.array(z.object({ name: TopicName, kind: z.enum(["global", "project", "adhoc"]) })) }),
  "receipt.mark": Ok.extend({ counts: z.object({
    requested: z.number().int().nonnegative().max(LIMITS.receiptIds),
    matched: z.number().int().nonnegative().max(LIMITS.receiptIds),
    marked_read: z.number().int().nonnegative().max(LIMITS.receiptIds),
    already_read: z.number().int().nonnegative().max(LIMITS.receiptIds),
    unmatched: z.number().int().nonnegative().max(LIMITS.receiptIds),
  }).optional() }),
  "deliveries.resync": z.object({ replayed: z.number().int().nonnegative() }),
  "deliveries.resync.page": z.object({
    session_id: SessionId, through: z.number().int().nonnegative(),
    cursor: z.number().int().nonnegative(), more: z.boolean(),
    deliveries: z.array(Notifications.deliver).max(RESYNC_PAGE_COUNT),
  }).strict(),
  "board.keys": z.object({
    keys: z.array(BoardKey).max(100), more: z.boolean(), next_after_key: BoardKey.nullable(),
  }).strict().refine(page => page.next_after_key === (page.more ? page.keys.at(-1) : null)),
  "board.get": z.object({ entries: z.array(BoardEntry) }),
  "board.history": z.object({
    entries: z.array(BoardEntry), more: z.boolean(),
    next_before_version: z.number().int().positive().nullable(),
  }),
  "status": z.object({
    protocol_version: z.number().int(), hosts: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(), messages: z.number().int().nonnegative(),
  }),
  "watch.poll": z.object({
    headers: z.array(MessageHeader), cursor: z.number().int().nonnegative().optional(),
    more: z.boolean(), state: z.enum(["watching", "dnd", "gone"]),
  }),
  "inbox.list": z.object({
    headers: z.array(MessageHeader),
    /** Pass as `since_seq` next time. */
    cursor: z.number().int().nonnegative(),
    more: z.boolean(),
  }),
  "message.read": z.object({ message: StoredMessage, state: ReceiptState }),
  /** Hub's answer to message.send. */
  "message.send": z.object({
    id: MessageId,
    wake_suppressed: z.literal("hop-limit").optional(),
    /** Per recipient session id: the delivery state the hub holds right after the send. */
    deliveries: z.record(SessionId, ReceiptState),
    /** True when this idempotency key had been seen before and nothing was created. */
    replayed: z.boolean(),
  }),
  /** What the shim's `send` tool returns to the agent: the hub result once acknowledged, or
   *  the local outbox entry while the hub is unreachable. `queued` is not a failure and must
   *  not be retried by sending again — the entry is delivered when the hub is back. */
  "send.local": z.discriminatedUnion("status", [
    z.object({ status: z.literal("sent"), wake_suppressed: z.literal("hop-limit").optional(), id: MessageId, deliveries: z.record(SessionId, ReceiptState), replayed: z.boolean() }),
    z.object({ status: z.literal("queued"), idempotency_key: z.string(), outbox_depth: z.number().int().nonnegative() }),
  ]),
  "board.put": z.object({
    entry: BoardEntry,
    /** True when the op_id had already been applied and this is that earlier version. */
    replayed: z.boolean(),
  }),
} as const;
