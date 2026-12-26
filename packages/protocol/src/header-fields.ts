import * as z from "zod";

// Shared by the hook header entrypoint and full RPC schemas.
export const MessageKind = z.enum(["dm", "topic", "broadcast", "request"]);
export const Priority = z.enum(["normal", "fyi"]);
export const ReceiptState = z.enum(["unread", "read"]);
export const MessageId = z.string().min(1).max(64);

// Limits (characters, i.e. JS string length — not bytes). Enforced on both the
// write methods and the records they produce.
export const LIMITS = {
  statusLine: 200,
  subject: 200,
  body: 64_000,
  boardKey: 120,
  boardBody: 16_384,
  topicName: 120,
  recipients: 20,
  receiptIds: 200,
  listLimit: 200,
  /** Characters of the body's first line shown in a header. */
  preview: 200,
  /** Headers injected per hook invocation. */
  headersPerInjection: 5,
  /** Characters of injected text per hook invocation, trailer included (vendor cap is 10,000). */
  injectionBudget: 4_000,
} as const;
