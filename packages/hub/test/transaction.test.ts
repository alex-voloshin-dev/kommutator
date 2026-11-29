import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errors, RpcFault, transaction, type HubContext } from "../src/context.js";
import { createHubRuntime, dispatch } from "../src/rpc.js";

function caught(fn: () => unknown): unknown {
  try { fn(); } catch (error) { return error; }
  throw new Error("expected failure");
}

describe("hub transaction failures", () => {
  let db: DatabaseSync;
  let ctx: HubContext;

  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE entries (value TEXT UNIQUE)");
    ctx = createHubRuntime({ db }).context;
  });
  afterEach(() => { vi.restoreAllMocks(); db.close(); });

  it("commits and returns the body result", () => {
    const result = { ok: true };
    expect(transaction(ctx, () => {
      db.prepare("INSERT INTO entries VALUES (?)").run("committed");
      return result;
    })).toBe(result);
    expect(db.prepare("SELECT * FROM entries").all()).toEqual([{ value: "committed" }]);
  });

  it.each([new Error("body failure"), new RpcFault(errors.unauthorized, "caller denied"), undefined])(
    "rethrows the original thrown value after successful rollback: %s", (primary) => {
      expect(caught(() => transaction(ctx, () => {
        db.prepare("INSERT INTO entries VALUES (?)").run("uncommitted");
        throw primary;
      }))).toBe(primary);
      expect(db.prepare("SELECT * FROM entries").all()).toEqual([]);
      expect(transaction(ctx, () => "next transaction")).toBe("next transaction");
    },
  );

  it("retains the SQLite constraint error when SQLite has already rolled back", () => {
    let primary: unknown;
    const failure = caught(() => transaction(ctx, () => {
      db.prepare("INSERT INTO entries VALUES (?)").run("synthetic-private-value");
      primary = caught(() => db.prepare("INSERT OR ROLLBACK INTO entries VALUES (?)").run("synthetic-private-value"));
      throw primary;
    }));

    expect(primary).toMatchObject({ code: "ERR_SQLITE_ERROR", message: expect.stringContaining("UNIQUE constraint failed") });
    expect(failure).toBeInstanceOf(AggregateError);
    if (!(failure instanceof AggregateError)) throw new Error("expected aggregate");
    expect(failure.cause).toBe(primary);
    expect(failure.errors).toHaveLength(2);
    expect(failure.errors[0]).toBe(primary);
    expect(failure.errors[1]).toMatchObject({ message: "cannot rollback - no transaction is active" });
    expect(db.prepare("SELECT * FROM entries").all()).toEqual([]);
    expect(transaction(ctx, () => "recovered")).toBe("recovered");
  });

  it("preserves a single RpcFault on the wire after successful rollback", () => {
    const primary = new RpcFault(errors.conflict, "version conflict");
    const report = vi.fn();
    const response = dispatch(JSON.stringify({ id: 0, method: "synthetic" }), () => transaction(ctx, () => {
      db.prepare("INSERT INTO entries VALUES (?)").run("uncommitted");
      throw primary;
    }), report);

    expect(response).toBe(JSON.stringify({ jsonrpc: "2.0", id: 0, error: { code: errors.conflict, message: "version conflict" } }));
    expect(report).not.toHaveBeenCalled();
    expect(db.prepare("SELECT * FROM entries").all()).toEqual([]);
    expect(transaction(ctx, () => "recovered")).toBe("recovered");
  });

  it.each([
    { primary: undefined, cleanup: "synthetic cleanup failure" },
    { primary: { detail: "synthetic private primary" }, cleanup: undefined },
  ])("retains non-Error primary and cleanup values: %s", ({ primary, cleanup }) => {
    const exec = db.exec.bind(db);
    const spy = vi.spyOn(db, "exec").mockImplementation((sql) => {
      exec(sql);
      if (sql === "ROLLBACK") throw cleanup;
    });
    const failure = caught(() => transaction(ctx, () => {
      db.prepare("INSERT INTO entries VALUES (?)").run("uncommitted");
      throw primary;
    }));

    expect(failure).toBeInstanceOf(AggregateError);
    if (!(failure instanceof AggregateError)) throw new Error("expected aggregate");
    expect(failure.cause).toBe(primary);
    expect(failure.errors).toHaveLength(2);
    expect(failure.errors[0]).toBe(primary);
    expect(failure.errors[1]).toBe(cleanup);
    expect(db.prepare("SELECT * FROM entries").all()).toEqual([]);
    spy.mockRestore();
    expect(transaction(ctx, () => "recovered")).toBe("recovered");
  });

  it("does not silently commit pending writes after rollback itself fails", () => {
    const primary = new Error("body failure");
    const cleanup = new Error("rollback unavailable");
    const exec = db.exec.bind(db);
    const spy = vi.spyOn(db, "exec").mockImplementation((sql) => {
      if (sql === "ROLLBACK") throw cleanup;
      exec(sql);
    });
    const failure = caught(() => transaction(ctx, () => {
      db.prepare("INSERT INTO entries VALUES (?)").run("uncommitted");
      throw primary;
    }));
    expect(failure).toBeInstanceOf(AggregateError);
    if (!(failure instanceof AggregateError)) throw new Error("expected aggregate");
    expect(failure.errors).toEqual([primary, cleanup]);
    spy.mockRestore();
    const body = vi.fn();
    expect(() => transaction(ctx, body)).toThrow("cannot start a transaction within a transaction");
    expect(body).not.toHaveBeenCalled();
    db.exec("ROLLBACK");
    expect(db.prepare("SELECT * FROM entries").all()).toEqual([]);
    expect(transaction(ctx, () => "recovered")).toBe("recovered");
  });

  it("does not roll back an existing transaction when BEGIN fails", () => {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO entries VALUES (?)").run("outer transaction");
    const body = vi.fn();
    expect(() => transaction(ctx, body)).toThrow("cannot start a transaction within a transaction");
    expect(body).not.toHaveBeenCalled();
    db.exec("COMMIT");
    expect(db.prepare("SELECT * FROM entries").all()).toEqual([{ value: "outer transaction" }]);
  });

  it("rolls back a real deferred-constraint COMMIT failure", () => {
    db.exec(`PRAGMA foreign_keys = ON;
      CREATE TABLE parents (id INTEGER PRIMARY KEY);
      CREATE TABLE children (parent INTEGER REFERENCES parents(id) DEFERRABLE INITIALLY DEFERRED)`);
    const failure = caught(() => transaction(ctx, () => {
      db.prepare("INSERT INTO children VALUES (?)").run(1);
    }));
    expect(failure).not.toBeInstanceOf(AggregateError);
    expect(failure).toMatchObject({ message: "FOREIGN KEY constraint failed" });
    expect(db.prepare("SELECT * FROM children").all()).toEqual([]);
    expect(transaction(ctx, () => "recovered")).toBe("recovered");
  });

  it.each([new Error("synthetic private SQL detail"), new RpcFault(errors.unauthorized, "caller denied")])(
    "redacts both failures and does not classify an uncertain commit as a rejection: %s", (primary) => {
      const exec = db.exec.bind(db);
      vi.spyOn(db, "exec").mockImplementation((sql) => {
        exec(sql);
        // Fault injection after actual commit: a thrown error is not proof of non-commit.
        if (sql === "COMMIT") throw primary;
      });
      const report = vi.fn();
      const response = dispatch(JSON.stringify({ id: "transaction-1", method: "synthetic" }), () => transaction(ctx, () => {
        db.prepare("INSERT INTO entries VALUES (?)").run("committed");
      }), report);
      expect(response).toBe(JSON.stringify({ jsonrpc: "2.0", id: "transaction-1", error: { code: -32603, message: "internal error" } }));
      expect(report).toHaveBeenCalledOnce();
      const failure: unknown = report.mock.calls[0]?.[0];
      expect(failure).toBeInstanceOf(AggregateError);
      if (!(failure instanceof AggregateError)) throw new Error("expected aggregate");
      expect(failure.cause).toBe(primary);
      expect(failure.errors[0]).toBe(primary);
      expect(failure.errors[1]).toMatchObject({ message: "cannot rollback - no transaction is active" });
      expect(db.prepare("SELECT * FROM entries").all()).toEqual([{ value: "committed" }]);
      vi.restoreAllMocks();
      expect(transaction(ctx, () => "recovered")).toBe("recovered");
    },
  );
});
