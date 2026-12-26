---
type: release
feature: combined-feedback
status: proposed
version: 0.22.0
breaking: []
---

# Kommutator 0.22.0 candidate

## Fixed

- Early IPC connections now wait for daemon initialization instead of encountering a missing session registry.
- Claude hooks carrying a top-level `agent_id` leave the main inbox unread. A root launched with a custom `agent_type` still receives previews. Clients that omit the nested marker cannot be distinguished by this check.
- Cold Claude SessionStart can bind locally before waiting for the hub. The existing whoami request finishes registration. A disconnect preserves the registration and triggers a flush. This reduces pressure on the 90 ms IPC deadline (#19).
- Lifecycle hooks defer delivery schemas, most plugin hooks avoid a full daemon status scan and key lookups no longer decode the entire session registry (#9). SessionEnd keeps retirement reconciliation.
- After a lost submit response, MCP send and ack can recover the result through one local lookup on the original client, with up to five seconds of additional wait. If the result remains unknown, keep the operation ID and use operation_status. Do not resend automatically (#87).

## Added

- Optional MCP send length reminders for explicit topic and project addresses (#88). See [configuration](../../OPERATIONS.md#optional-mcp-message-length-reminders). Disabled by default.

## Upgrade and limits

Update the hub and each host's daemon, then both marketplace plugins as applicable.
Restart MCP clients and check setup_status and whoami. Contract 4 and both database
schemas are unchanged. The cold registration optimization requires both updated
hooks and daemon. A slow disk can still exceed hook deadlines. Live Claude
subagent behavior, day-long operation, physical subnet rejection, unattended
reboot and native Windows/macOS clients remain unverified.
