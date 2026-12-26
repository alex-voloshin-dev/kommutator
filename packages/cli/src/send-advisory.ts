import { LIMITS, TopicName } from "@kommutator/protocol";

/** Optional local policy keyed by explicit addresses. Never resolve an audience for a warning. */
export function sendSoftLimits(raw: string | undefined): ReadonlyMap<string, number> {
  if (!raw) return new Map();
  try {
    if (raw.length > 16_384) throw new Error("oversized policy");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("expected map");
    const limits = new Map<string, number>();
    for (const [target, limit] of Object.entries(parsed)) {
      if (target !== "@project" && !(target.startsWith("topic:") && target === target.trim()
        && TopicName.safeParse(target.slice(6)).success)) throw new Error("invalid target");
      if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > LIMITS.body) {
        throw new Error("invalid limit");
      }
      limits.set(target, limit);
    }
    return limits;
  } catch {
    console.error("Ignoring invalid KOM_SEND_SOFT_LIMITS. Expected a JSON map of topic or @project addresses to positive body limits.");
    return new Map();
  }
}

export function withLengthWarning(result: unknown, targets: unknown, body: unknown, limits: ReadonlyMap<string, number>): unknown {
  if (!limits.size || !Array.isArray(targets) || typeof body !== "string" ||
      !result || typeof result !== "object" || !("status" in result) || result.status !== "sent" ||
      !("replayed" in result) || result.replayed !== false) return result;

  let limit: number = LIMITS.body;
  for (const target of targets) {
    if (typeof target !== "string") continue;
    const trimmed = target.trim();
    const address = trimmed.toLowerCase() === "@project" ? "@project" : trimmed;
    limit = Math.min(limit, limits.get(address) ?? LIMITS.body);
  }
  return body.length > limit ? { ...result, length_warning: { length: body.length, limit } } : result;
}
