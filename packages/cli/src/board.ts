import { defineCommand } from "citty";
import { Methods, Results } from "@kommutator/protocol";
import { IpcClient, cliHello } from "./ipc-client.js";

const selection = {
  session: { type: "string", required: true, description: "exact live local session ID from kom status; never inferred" },
  topic: { type: "string", required: true, description: "topic already joined by the selected session" },
} as const;

async function readBoard(method: "board.get" | "board.keys", input: unknown): Promise<void> {
  const params = Methods[method].parse(input);
  const client = new IpcClient({ hello: cliHello, lazyStart: false, retries: 0, timeoutMs: 5000 });
  try {
    const result = Results[method].parse(await client.call(method, params));
    console.log(JSON.stringify(result, null, 2));
  } finally { client.close(); }
}

export const boardCommand = defineCommand({
  meta: { name: "board", description: "read topic boards as an explicitly selected local session (JSON output)" },
  subCommands: {
    keys: defineCommand({
      meta: { name: "keys", description: "list a page of keys without bodies" },
      args: {
        ...selection,
        "after-key": { type: "string", description: "exclusive next_after_key from the previous page" },
        limit: { type: "string", description: "page size, 1–100 (default 50)" },
      } as const,
      run: async ({ args }) => readBoard("board.keys", {
        session_id: args.session, topic: args.topic, after_key: args["after-key"],
        limit: args.limit === undefined ? undefined : Number(args.limit),
      }),
    }),
    get: defineCommand({
      meta: { name: "get", description: "read one board entry; a missing key returns an empty entries array" },
      args: { ...selection, key: { type: "string", required: true, description: "exact board key, for example decisions" } } as const,
      run: async ({ args }) => readBoard("board.get", { session_id: args.session, topic: args.topic, key: args.key }),
    }),
    list: defineCommand({
      meta: { name: "list", description: "list current entries with bodies, ordered by key; no history or receipts" },
      args: selection,
      run: async ({ args }) => readBoard("board.get", { session_id: args.session, topic: args.topic }),
    }),
    revert: defineCommand({
      meta: { name: "revert", description: "deferred board mutation" },
      run: () => { throw new Error("kom board revert: deferred; see docs/MVP_PLAN.md"); },
    }),
  },
});
