import { expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));
it("validates arguments before IPC and never starts a missing daemon", async () => {
  const home = await mkdtemp(join(tmpdir(), "kom-outbox-cli-"));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [entry, "outbox", ...args], {
    env: { ...process.env, KOM_HOME: home, NODE_ENV: "production" }, timeout: 5000,
  });
  try {
    await expect(run("inspect", "--id", "1.5")).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("positive integer") });
    await expect(run("dispose", "--id", "1", "--revision", "short", "--request-id", "invalid", "--reason", "work-reconciled", "--reference", "ticket")).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("Invalid outbox arguments") });
    await expect(run("inspect", "--id", "1")).rejects.toMatchObject({ code: 1 });
    expect(await readdir(home)).toEqual([]);
  } finally { await rm(home, { recursive: true, force: true }); }
});
