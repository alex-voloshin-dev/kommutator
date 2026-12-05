import { afterEach, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { RegisteredSession } from "@kommutator/protocol";
import { backupDatabase, openDatabase } from "../src/db.js";
import { createHubRuntime } from "../src/rpc.js";
import type { HubPeer } from "../src/context.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));
function paths() {
  const dir = mkdtempSync(join(tmpdir(), "kom-shared-migration-")); dirs.push(dir);
  return { path: join(dir, "hub.db"), backup: join(dir, "backup.db") };
}
function legacy(path: string) {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL("./fixtures/schema-8.sql", import.meta.url), "utf8"));
  db.exec("PRAGMA user_version = 8");
  return db;
}

it("migrates actual schema8 and historical registration snapshots, preserving the checked backup", () => {
  const { path, backup } = paths(); const old = legacy(path);
  const snapshot = { id: "old-session", host: "old-host", name: "old", handle: "old@old-host", vendor: "other", state: "active", incarnation: 0, wake: "on", capability: "none" };
  old.prepare("INSERT INTO hosts(name) VALUES (?)").run(snapshot.host);
  old.prepare("INSERT INTO sessions(id, host, name, handle, vendor, reg_id, started_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(snapshot.id, snapshot.host, snapshot.name, snapshot.handle, snapshot.vendor, "old-registration", "2026-12-04", "2026-12-04");
  old.prepare("INSERT INTO session_registrations VALUES (?, ?, 'register', ?)").run("old-registration", snapshot.id, JSON.stringify(snapshot));
  backupDatabase(old, backup); old.close();
  const db = openDatabase(path); const copy = new DatabaseSync(backup);
  try {
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 9 });
    expect(copy.prepare("PRAGMA user_version").get()).toEqual({ user_version: 8 });
    expect(copy.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
    expect(db.prepare("SELECT identity_scope, source_kind FROM sessions").get()).toEqual({ identity_scope: "session", source_kind: null });
    expect(db.prepare("SELECT session_json FROM session_registrations").get()).toEqual({ session_json: JSON.stringify(snapshot) });
    const runtime = createHubRuntime({ db }); const peer: HubPeer = {};
    runtime.dispatch(JSON.stringify({ id: 1, method: "hello", params: { host: "old-host", agentd_version: "test", protocol_version: 1 } }), peer);
    const reply = runtime.dispatch(JSON.stringify({ id: 2, method: "session.upsert", params: { op: "register", reg_id: "old-registration", session: { host: "old-host", name: "new-name", vendor: "other" } } }), peer);
    expect(JSON.parse(reply ?? "null")).toMatchObject({ result: { replayed: true, session: RegisteredSession.parse(snapshot) } });
  } finally { db.close(); copy.close(); }
});

it("rolls back schema8 columns and version when a trigger creation fails", () => {
  const { path } = paths(); const old = legacy(path);
  old.exec("CREATE TRIGGER sessions_scope_update BEFORE UPDATE ON sessions BEGIN SELECT 1; END"); old.close();
  expect(() => openDatabase(path)).toThrow();
  const db = new DatabaseSync(path);
  try {
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 8 });
    expect(db.prepare("PRAGMA table_info(sessions)").all().some(row => row.name === "identity_scope")).toBe(false);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'sessions_shared_insert'").get()).toBeUndefined();
    expect(db.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
  } finally { db.close(); }
});
