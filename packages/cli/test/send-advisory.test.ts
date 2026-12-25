import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it, vi } from "vitest";
import { createMcpServer } from "../src/mcp.js";
import { sendSoftLimits, withLengthWarning } from "../src/send-advisory.js";

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const sent = { status: "sent", replayed: false, id: "message", wake_suppressed: "hop-limit" };
const policy = '{"topic:team":4,"topic:project:org/repo":3,"@project":2}';

it("warns only in the local MCP result after a single unchanged submission", async () => {
  vi.stubEnv("KOM_SEND_SOFT_LIMITS", policy);
  const call = vi.fn(async () => sent);
  const server = createMcpServer({ call, close() {} });
  const client = new Client({ name: "codex", version: "test" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  try {
    const to = ["topic:team", "topic:project:org/repo", "peer@host"];
    const body = "🔥🔥";
    const result = await client.callTool({ name: "send", arguments: { to, body } });
    expect(call).toHaveBeenCalledExactlyOnceWith("operation.submit", {
      operation_id: expect.any(String), method: "message.send",
      params: { message: { to, body, kind: "dm", priority: "normal", origin: "agent", force_wake: false } },
    });
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toEqual({
      ...sent, operation_id: expect.any(String), length_warning: { length: 4, limit: 3 },
    });
  } finally {
    await client.close();
    await server.close();
  }
});

it("matches literal topic case, normalizes @project and allows the exact threshold", () => {
  const limits = sendSoftLimits(policy);
  expect(withLengthWarning(sent, ["topic:team"], "1234", limits)).toBe(sent);
  expect(withLengthWarning(sent, ["topic:Team"], "12345", limits)).toBe(sent);
  expect(withLengthWarning(sent, [" @PROJECT "], "123", limits)).toEqual({ ...sent, length_warning: { length: 3, limit: 2 } });
  expect(withLengthWarning(sent, ["topic:team"], "12345", sendSoftLimits(undefined))).toBe(sent);
});

it.each([{ status: "queued" }, { outcome: "unknown" }, { outcome: "blocked" }, { ...sent, replayed: true }])(
  "preserves non-fresh confirmations and unresolved sends %j", result => {
    expect(withLengthWarning(result, ["topic:team"], "12345", sendSoftLimits(policy))).toBe(result);
  },
);

it.each(["secret", "x".repeat(16_385), "[]", '{"topic:team":4,"all":2}', '{"@project":0}', '{"@project":64001}'])(
  "disables invalid policy without printing values", raw => {
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(sendSoftLimits(raw).size).toBe(0);
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Ignoring invalid KOM_SEND_SOFT_LIMITS"));
    expect(diagnostic.mock.calls[0]![0]).not.toContain(raw);
  },
);
