import { afterEach, expect, it, vi } from "vitest";
import { Results } from "@kommutator/protocol";
import { createConformanceHarness } from "../src/testing.js";
import { PhaseRecorder, PhaseRecordSchema } from "../src/phase-recorder.js";
import type { HubEvent } from "../src/events.js";

afterEach(() => vi.restoreAllMocks());

function fixture(mode: "disabled" | "enabled" | "faulting") {
  const phases = mode === "disabled" ? undefined : new PhaseRecorder();
  if (mode === "faulting") vi.spyOn(phases!, "record").mockImplementation(() => { throw new Error("diagnostic-canary"); });
  let id = 0;
  const h = createConformanceHarness({ now: () => "2026-12-02T00:00:00.000Z", newId: () => `fixture-${++id}`, ...(phases ? { phases } : {}) });
  const events: HubEvent[] = [];
  const wire: (string | undefined)[] = [];
  h.runtime.events.subscribe(event => events.push(event));
  const original = h.runtime.dispatch.bind(h.runtime);
  vi.spyOn(h.runtime, "dispatch").mockImplementation((raw, peer) => { const reply = original(raw, peer); wire.push(reply); return reply; });
  try {
    const a = h.connect("a"), b = h.connect("b");
    const author = Results["session.upsert"].parse(a.request("session.upsert", { op: "register", reg_id: "a-registration", session: { host: "a", name: "author", vendor: "other", project_key: "same" } })).session;
    const reader = Results["session.upsert"].parse(b.request("session.upsert", { op: "register", reg_id: "b-registration", session: { host: "b", name: "reader", vendor: "other", project_key: "same" } })).session;
    const sender = a.bindSession(author.id), recipient = b.bindSession(reader.id);
    for (const session of [sender, recipient]) session.request("topic.join", { name: "shared-topic" });
    const mutation = { idempotency_key: "private-replay-canary", message: { from: "", to: [reader.handle], body: "private-payload-canary" } };
    // Deliberately discard committed response, then recover using the same replay key.
    sender.request("message.send", mutation);
    const replay = Results["message.send"].parse(sender.request("message.send", mutation));
    expect(replay.replayed).toBe(true);
    expect(Object.keys(replay.deliveries)).toHaveLength(1);
    recipient.request("inbox.list", { unread_only: true });
    recipient.request("message.read", { id: replay.id });
    recipient.request("receipt.mark", { ids: [replay.id], state: "read" });
    const board = { topic: "shared-topic", key: "key", body: "private-board-canary", op_id: "board-one" };
    sender.request("board.put", board);
    sender.request("board.put", board);
    sender.request("board.put", { ...board, body: "revision", op_id: "board-two", if_version: 1 });
    expect(() => sender.request("board.put", { ...board, op_id: "board-conflict", if_version: 1 })).toThrow();
    sender.request("board.history", { topic: "shared-topic", key: "key" });
    expect(() => sender.request("board.get", { topic: "foreign-topic" })).toThrow();
    expect(() => a.request("message.read", { session_id: reader.id, id: replay.id })).toThrow();
    h.runtime.dispatch('{"method":"session.heartbeat","params":{"session_id":"' + author.id + '","state":"idle"}}', { host: "a" });
    for (const raw of ["{", "[]", '{"id":1,"method":"private-method-canary"}']) h.runtime.dispatch(raw, {});
    const rows = ["hosts", "sessions", "messages", "deliveries", "topics", "memberships", "board_entries", "board_versions", "session_registrations"].map(table => h.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
    if (phases && mode === "enabled") {
      const records = [];
      while (phases.pending) records.push(...phases.take(64));
      expect(records.length).toBeGreaterThan(100);
      for (const record of records) PhaseRecordSchema.parse(record);
      expect(JSON.stringify(records)).not.toContain("canary");
    }
    return { wire, rows, events, deliveries: [a.deliveries, b.deliveries] };
  } finally { h.close(); }
}

it("keeps bytes, replay, sequences, receipts, board CAS/history, authority and event order identical", () => {
  const baseline = fixture("disabled");
  expect(fixture("enabled")).toEqual(baseline);
  expect(fixture("faulting")).toEqual(baseline);
});
