import { defineCommand } from "citty";
import { OutboxDispose, OutboxDisposeResult, OutboxInspect, OutboxInspection } from "@kommutator/protocol";
import { IpcClient, cliHello } from "./ipc-client.js";

export async function manageOutbox(action: "inspect" | "dispose", raw: unknown): Promise<unknown> {
  const params = (action === "inspect" ? OutboxInspect : OutboxDispose).safeParse(raw);
  if (!params.success) throw new Error("Invalid outbox arguments; inspect requires a positive integer ID, dispose additionally requires revision, request-id UUID, reason work-reconciled and a printable reference");
  const client = new IpcClient({ hello: cliHello, lazyStart: false });
  try {
    const result = await client.call(`outbox.${action}`, params.data);
    return (action === "inspect" ? OutboxInspection : OutboxDisposeResult).parse(result);
  } finally { client.close(); }
}
function command(action: "inspect" | "dispose") {
  return defineCommand({ meta: { name: action, description: action === "inspect" ? "preview one retained outbox row without payloads" : "stop one reconciled blocked row; explicit operator authorization required" },
    args: { id: { type: "string", required: true }, ...(action === "dispose" ? {
      revision: { type: "string" as const, required: true }, "request-id": { type: "string" as const, required: true },
      reason: { type: "string" as const, required: true, description: "Only accepted value: work-reconciled" }, reference: { type: "string" as const, required: true },
    } : {}) },
    async run({ args }) {
      if (!/^[1-9][0-9]*$/.test(args.id)) throw new Error("outbox ID must be a positive integer");
      const input = args as Record<string, unknown>;
      const params = { id: Number(args.id), ...(action === "dispose" ? {
        revision: input["revision"], request_id: input["request-id"], reason: input["reason"], reference: input["reference"],
      } : {}) };
      console.log(JSON.stringify(await manageOutbox(action, params), null, 2));
    },
  });
}
export const outboxCommand = defineCommand({ meta: { name: "outbox", description: "inspect/dispose retained blocked work locally; never resends or starts the daemon" },
  subCommands: { inspect: command("inspect"), dispose: command("dispose") } });
