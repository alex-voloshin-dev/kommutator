import { DatabaseSync } from "node:sqlite";
import * as z from "zod";
import { Session, Notifications } from "@kommutator/protocol";
import type { LocalSession } from "./adapters/types.js";

export const STATE_SCHEMA_VERSION = 6;

export { processStart, processExists } from "./process.js";

export type GoneReason = "liveness" | "session-end" | "superseded";
export const LocalRecordSchema = z.object({
  key: z.string(), session: Session.extend({ handle: z.string().optional() }),
  ownerGeneration: z.number().int().positive().optional(),
  lifecycleEpoch: z.number().int().nonnegative().default(0),
  goneReason: z.enum(["liveness", "session-end", "superseded"]).optional(),
  pid: z.number().optional(), processStartedAt: z.string().optional(),
  endpoint: z.string().optional(), token: z.string().optional(), permissionMode: z.string().optional(),
  inboundPolicy: z.enum(["default", "accept", "hold", "refuse"]).optional(),
  acked: z.number().int().nonnegative().default(0),
  lastWake: z.number().optional(), stopBlocked: z.boolean().default(false),
});
export interface LocalRecord extends LocalSession {
  key: string;
  ownerGeneration?: number;
  goneReason?: GoneReason;
  lifecycleEpoch?: number;
  session: z.infer<typeof LocalRecordSchema>["session"];
  acked: number;
  lastWake?: number;
  stopBlocked: boolean;
}
const SessionRow = z.object({ record: z.string() });
// SQLite converts lone surrogates to replacement characters on UTF-8 binding.
function checkKey(key: string): void {
  if (/[\uD800-\uDFFF]/u.test(key)) throw new Error("Invalid session key");
}
const OutboxRow = z.object({
  id: z.number(), local_key: z.string(), method: z.string(), params: z.string(), created_at: z.number(),
  error: z.string().nullable(),
});
export type OutboxEntry = z.infer<typeof OutboxRow>;
export type Delivery = z.infer<typeof Notifications.deliver>;

/** One restricted SQLite file contains identity, replay keys and wake work. */
export class Registry {
  readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    const version = z.object({ user_version: z.number() }).parse(this.db.prepare("PRAGMA user_version").get()).user_version;
    if (version !== 0 && version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== STATE_SCHEMA_VERSION) { this.db.close(); throw new Error("unsupported agentd state schema"); }
    try { this.db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS sessions (local_key TEXT PRIMARY KEY, record TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT, local_key TEXT NOT NULL, method TEXT NOT NULL,
        params TEXT NOT NULL, created_at INTEGER NOT NULL, error TEXT
      );
      CREATE TABLE IF NOT EXISTS deliveries (
        session_id TEXT NOT NULL, seq INTEGER NOT NULL, notification TEXT NOT NULL,
        acted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (session_id, seq)
      );
      CREATE TABLE IF NOT EXISTS mutation_observations (
        operation_id TEXT PRIMARY KEY, owner TEXT NOT NULL, session_id TEXT,
        method TEXT NOT NULL, outbox_id INTEGER NOT NULL UNIQUE,
        created_at INTEGER NOT NULL, observed_at INTEGER NOT NULL,
        outcome TEXT NOT NULL, result TEXT, error TEXT
      );
      CREATE INDEX IF NOT EXISTS mutation_owner ON mutation_observations(owner, observed_at);
      CREATE INDEX IF NOT EXISTS mutation_terminal ON mutation_observations(outcome, observed_at, outbox_id);
      CREATE TABLE IF NOT EXISTS outbox_dispositions (
        outbox_id INTEGER PRIMARY KEY REFERENCES outbox(id), request_id TEXT NOT NULL UNIQUE,
        revision TEXT NOT NULL, disposed_at INTEGER NOT NULL, reason TEXT NOT NULL,
        reference TEXT NOT NULL, actor TEXT NOT NULL, observation_snapshot TEXT,
        charged_bytes INTEGER NOT NULL
      );
      PRAGMA user_version = ${STATE_SCHEMA_VERSION};
      COMMIT;
    `); } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* The transaction may not have started. */ }
      this.db.close();
      throw error;
    }
  }
  transaction<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = run(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  private decode(row: unknown): LocalRecord {
    const { record } = SessionRow.parse(row);
    const value = LocalRecordSchema.parse(JSON.parse(record));
    return {
      key: value.key, session: value.session, acked: value.acked, stopBlocked: value.stopBlocked, lifecycleEpoch: value.lifecycleEpoch,
      ...(value.ownerGeneration !== undefined ? { ownerGeneration: value.ownerGeneration } : {}),
      ...(value.goneReason !== undefined ? { goneReason: value.goneReason } : {}),
      ...(value.pid !== undefined ? { pid: value.pid } : {}),
      ...(value.processStartedAt !== undefined ? { processStartedAt: value.processStartedAt } : {}),
      ...(value.endpoint !== undefined ? { endpoint: value.endpoint } : {}),
      ...(value.token !== undefined ? { token: value.token } : {}),
      ...(value.permissionMode !== undefined ? { permissionMode: value.permissionMode } : {}),
      ...(value.inboundPolicy !== undefined ? { inboundPolicy: value.inboundPolicy } : {}),
      ...(value.lastWake !== undefined ? { lastWake: value.lastWake } : {}),
    };
  }
  all(): LocalRecord[] {
    return this.db.prepare("SELECT record FROM sessions").all().map(row => this.decode(row));
  }
  get(key: string): LocalRecord | undefined {
    checkKey(key);
    const row = this.db.prepare("SELECT record FROM sessions WHERE local_key = ?").get(key);
    if (!row) return undefined;
    const value = this.decode(row);
    if (value.key !== key) throw new Error("Session key mismatch");
    return value;
  }
  byId(id: string): LocalRecord | undefined { return this.all().find((r) => r.session.id === id); }
  save(record: LocalRecord): void {
    checkKey(record.key);
    this.db.prepare("INSERT INTO sessions(local_key,record) VALUES(?,?) ON CONFLICT(local_key) DO UPDATE SET record=excluded.record").run(record.key, JSON.stringify(record));
  }
  enqueue(key: string, method: string, params: unknown, now: number): number {
    return Number(this.db.prepare("INSERT INTO outbox(local_key,method,params,created_at) VALUES(?,?,?,?)").run(key, method, JSON.stringify(params), now).lastInsertRowid);
  }
  outbox(): OutboxEntry[] { return this.db.prepare("SELECT * FROM outbox WHERE NOT EXISTS (SELECT 1 FROM outbox_dispositions d WHERE d.outbox_id=outbox.id) ORDER BY id").all().map((row) => OutboxRow.parse(row)); }
  outboxEntry(id: number): OutboxEntry | undefined {
    const row = this.db.prepare("SELECT * FROM outbox WHERE id=?").get(id);
    return row ? OutboxRow.parse(row) : undefined;
  }
  activeOutboxEntry(id: number): OutboxEntry | undefined {
    return this.isDisposed(id) ? undefined : this.outboxEntry(id);
  }
  isDisposed(id: number): boolean { return Boolean(this.db.prepare("SELECT 1 FROM outbox_dispositions WHERE outbox_id=?").get(id)); }
  disposedCount(): number { return z.object({ count: z.number() }).parse(this.db.prepare("SELECT COUNT(*) AS count FROM outbox_dispositions").get()).count; }
  updateParams(id: number, params: unknown): void { this.db.prepare("UPDATE outbox SET params=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM outbox_dispositions WHERE outbox_id=outbox.id)").run(JSON.stringify(params), id); }
  remove(id: number): void { this.db.prepare("DELETE FROM outbox WHERE id=? AND NOT EXISTS (SELECT 1 FROM outbox_dispositions WHERE outbox_id=outbox.id)").run(id); }
  fail(id: number, reason: string): void { this.db.prepare("UPDATE outbox SET error=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM outbox_dispositions WHERE outbox_id=outbox.id)").run(reason, id); }
  receive(delivery: Delivery): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO deliveries(session_id,seq,notification) VALUES(?,?,?)").run(delivery.session_id, delivery.seq, JSON.stringify(delivery)).changes === 1;
  }
  hasPendingWake(id: string): boolean {
    return this.db.prepare("SELECT 1 FROM deliveries WHERE session_id=? AND acted=0 AND json_extract(notification, '$.wake') = 1 LIMIT 1").get(id) !== undefined;
  }
  pending(id: string): Delivery[] {
    return this.db.prepare("SELECT notification FROM deliveries WHERE session_id=? AND acted=0 ORDER BY seq").all(id)
      .map((row) => Notifications.deliver.parse(JSON.parse(z.object({ notification: z.string() }).parse(row).notification)));
  }
  acted(record: LocalRecord, seq: number): void {
    this.transaction(() => {
      record = this.get(record.key) ?? record;
      this.db.prepare("UPDATE deliveries SET acted=1 WHERE session_id=? AND seq=?").run(record.session.id ?? "", seq);
      // Missing/read-before-received sequence numbers can conservatively hold the cursor
      // back. Durable per-sequence dedupe still prevents duplicate native attempts.
      const rows = this.db.prepare("SELECT seq,acted FROM deliveries WHERE session_id=? AND seq>? ORDER BY seq").all(record.session.id ?? "", record.acked);
      for (const row of rows) {
        const next = z.object({ seq: z.number(), acted: z.number() }).parse(row);
        if (next.seq !== record.acked + 1 || next.acted !== 1) break;
        record.acked = next.seq;
      }
      this.save(record);
    });
  }
  close(): void { this.db.close(); }
}
