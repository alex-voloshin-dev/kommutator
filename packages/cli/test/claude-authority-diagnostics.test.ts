import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processStart } from "@kommutator/agentd/process";
import { activeClaudeRegistration, saveClaudeRegistration } from "../src/plugin-context.js";
import type { Hello } from "../src/ipc-client.js";

vi.mock("@kommutator/agentd/process", async importOriginal => {
  const actual = await importOriginal<typeof import("@kommutator/agentd/process")>();
  return { ...actual, processStart: vi.fn(actual.processStart) };
});
let home: string;
const oldHome = process.env.KOM_HOME;
const hello: Hello = { client: "hook", protocol_version: 1, runtime_contract: 4, vendor: "claude-code",
  vendor_session_id: "private-vendor-marker", token: "private-token-marker", pid: process.pid, ppid: process.pid, cwd: "/private-cwd-marker" };
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "kom-authority-reasons-")); process.env.KOM_HOME = home;
  const actual = await vi.importActual<typeof import("@kommutator/agentd/process")>("@kommutator/agentd/process");
  vi.mocked(processStart).mockReset().mockImplementation(actual.processStart);
});
afterEach(async () => {
  if (oldHome === undefined) delete process.env.KOM_HOME; else process.env.KOM_HOME = oldHome;
  await rm(home, { recursive: true, force: true });
});
async function journal() {
  await saveClaudeRegistration(hello);
  const name = (await readdir(join(home, "contexts"))).find(name => name.endsWith(".d"));
  if (!name) throw new Error("fixture journal missing");
  return join(home, "contexts", name);
}
async function failure(reason: string) {
  const error = await activeClaudeRegistration(process.pid).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(Error);
  const message = (error as Error).message;
  expect(message).toContain(`Reason: ${reason}.`);
  expect(message).toContain("Run /exit, then run claude --resume from a terminal in the same project and select this conversation");
  for (const privateValue of [home, hello.vendor_session_id, hello.token, hello.cwd, "EISDIR", "ENOENT"])
    if (privateValue) expect(message).not.toContain(privateValue);
}
it("classifies an empty authority directory without inventing a registration", async () => {
  const directory = await journal();
  await rm(join(directory, "1.json"));
  await failure("missing-authority");
  expect(await readdir(directory)).toEqual([]);
});
it("does not reflect malformed journal contents or mismatched identity fields", async () => {
  const directory = await journal();
  const path = join(directory, "1.json");
  const record = JSON.parse(await readFile(path, "utf8")) as { generation: number };
  await writeFile(path, "private-token-marker invalid JSON");
  await failure("malformed-authority");
  record.generation++;
  await writeFile(path, JSON.stringify(record));
  await failure("mismatched-authority");
});
it("reports unreadable retirement evidence without bypassing it", async () => {
  const directory = await journal();
  await mkdir(join(directory, "1.ended"));
  await failure("unreadable-authority");
});
it("distinguishes unavailable birth evidence from a changed process after the journal read", async () => {
  const registration = await saveClaudeRegistration(hello);
  if (!registration) throw new Error("fixture authority missing");
  vi.mocked(processStart).mockResolvedValueOnce(undefined);
  await failure("process-birth-unavailable");
  vi.mocked(processStart).mockResolvedValueOnce(registration.birth).mockResolvedValueOnce(`${registration.birth}-changed`);
  await failure("changed-authority");
  vi.mocked(processStart).mockResolvedValueOnce(registration.birth).mockResolvedValueOnce(undefined);
  await failure("process-birth-unavailable");
});

it("rejects a newly published generation during validation instead of returning the previous conversation", async () => {
  const registration = await saveClaudeRegistration(hello);
  if (!registration) throw new Error("fixture authority missing");
  vi.mocked(processStart).mockResolvedValueOnce(registration.birth).mockImplementationOnce(async () => {
    await saveClaudeRegistration({ ...hello, vendor_session_id: "next-conversation" });
    return registration.birth;
  });
  await failure("changed-authority");
  const current = await activeClaudeRegistration(process.pid);
  expect(current.hello.vendor_session_id).toBe("next-conversation");
  expect(current.generation).not.toBe(registration.generation);
});

it("rejects retirement published during validation and never resurrects that authority", async () => {
  const directory = await journal();
  const registration = await activeClaudeRegistration(process.pid);
  vi.mocked(processStart).mockResolvedValueOnce(registration.birth).mockImplementationOnce(async () => {
    await writeFile(join(directory, "1.ended"), "");
    return registration.birth;
  });
  await failure("ended-authority");
  await failure("ended-authority");
  expect((await readdir(directory)).sort()).toEqual(["1.ended", "1.json"]);
});
