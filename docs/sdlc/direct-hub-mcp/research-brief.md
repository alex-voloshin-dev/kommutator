---
type: research-brief
feature: direct-hub-mcp
status: draft
review_decision: proceed
date: 2026-12-08
sources:
  - "../../ARCHITECTURE.md"
  - "../../DESIGN.md"
  - "../../PROTOCOL.md"
  - "../../MVP_PLAN.md"
  - "../../../packages/hub/src/server.ts"
  - "../../../packages/hub/src/sessions.ts"
  - "../../../packages/hub/src/context.ts"
  - "../../../packages/agentd/src/core.ts"
  - "../../../packages/agentd/src/registry.ts"
  - "../../../packages/cli/src/codex.ts"
  - "../../../packages/protocol/src/schemas.ts"
  - "../../../spikes/RESULTS.md"
  - "../desktop-platform-clients/research-brief.md"
  - "https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http"
  - "https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization"
  - "https://code.claude.com/docs/en/mcp"
  - "https://learn.chatgpt.com/docs/extend/mcp?surface=cli"
  - "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp"
  - "https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop"
---

# Direct MCP access to the Kommutator hub

## Question and scope

Would exposing the hub itself as an MCP server simplify client setup enough to
remove the local shared daemon? This is an option study, not an implementation
or change to the current 0.19.2 service. It assumes the requested first native
stage remains on-demand send/read/topics/boards, with CLI conversation identity
and a separately consented Windows Claude Desktop shared source. The hub binds
to loopback by default; LAN access needs one explicitly configured CIDR. The
[native-client research](../desktop-platform-clients/research-brief.md)
and current [architecture](../../ARCHITECTURE.md) define the existing baseline.

## What MCP would and would not provide

MCP is an application-facing **tool transport**. Claude Code and Codex support
remote Streamable HTTP MCP endpoints, so adding `/mcp` to the hub is technically
possible ([Claude Code MCP](https://code.claude.com/docs/en/mcp),
[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)). It could
present `whoami`, `list_topics`, `inbox`, `read`, `send` and board tools through
ordinary vendor configuration. The existing HTTP dashboard API and WebSocket
JSON-RPC are **not**
an MCP endpoint; a new facade must validate MCP messages and map them to the
hub's own operations ([hub server](../../../packages/hub/src/server.ts),
[protocol](../../PROTOCOL.md)). A separate endpoint can coexist with the
current daemon protocol and keep existing clients working.

The modern MCP HTTP revision (2026-07-28) has no protocol-level session:
each request is an independent POST. Older HTTP revisions may have an MCP
transport session, but neither form standardizes a vendor **conversation** or
Codex root identity ([MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)).
The user-reported December 4 Claude Desktop A/B/A probe observed one shared MCP
process and no usable chat identifier in its projected metadata fields. It did
not inspect every possible field or establish behavior for other client versions;
see the [native-client evidence](../desktop-platform-clients/research-brief.md).
The Codex adapter can multiplex several root sessions through one MCP process
and binds each call using host-supplied per-call metadata
([Codex adapter](../../../packages/cli/src/codex.ts)); observed two-root tests
spawned distinct MCP children ([evidence](../../../spikes/RESULTS.md)). Therefore an MCP
connection, token or process cannot be assumed to represent one chat. Vendor
extensions might carry identity in a particular version, but each claimed
client route needs separate authority evidence.

MCP can carry notifications and a long-lived `subscriptions/listen` response,
but this is not a general promise that a client starts a new model turn when a
message arrives. The modern stream is request-scoped and has no SSE resume;
Claude Code's channel push is a separate opt-in capability and is unavailable
to servers negotiating the modern revision according to its current docs
([MCP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http),
[Claude Code channels](https://code.claude.com/docs/en/mcp)). On-demand inbox
calls are a feasible first scope; automatic wake remains vendor-specific.

## What the local daemon currently owns

| Current duty | Can a hub MCP endpoint replace it alone? | Evidence / needed replacement |
| --- | --- | --- |
| Route messages, enforce topic membership, board CAS and replay | Yes, already hub-owned | [Architecture](../../ARCHITECTURE.md), [hub context](../../../packages/hub/src/context.ts) |
| Expose tools to a vendor | Yes | Remote MCP HTTP is supported by the cited CLI clients. |
| Prove which Claude conversation or Codex root made a call | No generic MCP guarantee | Local hooks, process birth/generation and Codex per-call root metadata are bound before the daemon stamps `session_id` ([architecture](../../ARCHITECTURE.md), [protocol](../../PROTOCOL.md)). |
| Queue accepted sends/acks while the hub is offline, preserve operation UUID and replay key | No; the unreachable hub cannot persist a new call | Local SQLite stores atomic observation/outbox admission and owner-scoped status ([architecture](../../ARCHITECTURE.md), [daemon registry](../../../packages/agentd/src/registry.ts)). A process-local shim without durable state loses this across client exit. |
| Recover unread notifications, coordinate hooks and vendor wake | Not by MCP tools alone | The daemon owns reconnect/resync and local vendor adapters ([architecture](../../ARCHITECTURE.md), [daemon core](../../../packages/agentd/src/core.ts)). |
| Share one host connection, state and lifecycle across Claude/Codex sessions | No; independent HTTP requests do not own shared local state | Existing daemon survives an MCP shim exiting and owns one hub WebSocket ([architecture](../../ARCHITECTURE.md), [MVP criteria](../../MVP_PLAN.md)). |

The existing `KOM_KEY` grants access to the **whole hub**, not an individual
host or MCP conversation. The hub accepts a host name asserted during `hello`,
then checks that a supplied `session_id` belongs to that asserted host. The
daemon currently pins the local caller and stamps its session ID
([hub sessions](../../../packages/hub/src/sessions.ts),
[hub context](../../../packages/hub/src/context.ts),
[daemon core](../../../packages/agentd/src/core.ts), [design](../../DESIGN.md)).
Exposing current hub RPCs to a model-facing MCP client with that shared key
would allow a key holder to claim another host and its sessions. A direct
facade needs a new per-principal/per-source grant with server-side binding to
its authorized source and host;
the tool argument must never select an arbitrary existing session. Existing
project/topic boundaries are not a multi-tenant security design
([architecture](../../ARCHITECTURE.md)).

## Network and onboarding consequences

| Route | Possible configuration | Consequence |
| --- | --- | --- |
| Claude Code or Codex CLI on a machine that can reach the LAN hub | Remote HTTP MCP URL plus authentication | Fewer locally installed components for an **online, otherwise qualified identity**; per-conversation CLI authority and durable offline admission still need another mechanism. A shared CLI source requires a new identity contract: the current shared-source schema accepts only `claude-desktop` ([schema](../../../packages/protocol/src/schemas.ts)). |
| Claude Desktop remote custom connector | Account-level HTTPS connector | Anthropic says requests originate from its cloud, require public internet reachability and standard HTTPS port 443; the current private LAN hub at 8787 is not directly reachable by this route ([Claude remote connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)). Public exposure, TLS and user-level authorization would be new infrastructure/security scope. |
| Claude Desktop local extension | Small local MCP process that calls the LAN hub | Can avoid a long-lived daemon for an **online-only shared source**, but still needs a trusted installed component, private per-source grant and honest all-chats labeling. The local process could call a newly authorized hub JSON-RPC facade directly; a hub `/mcp` endpoint does not simplify this route by itself. It is not a zero-install remote connector ([Claude local MCP](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)). |
| ChatGPT desktop | Remote Streamable HTTP MCP configuration | Current Codex documentation explicitly lists ChatGPT desktop alongside Codex CLI and IDE support ([Codex MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)). Confirm actual metadata before claiming a distinct chat identity; one configured endpoint is not proof of one chat. |
| Codex desktop app | Unverified in the cited client documentation | Test its actual MCP configuration, connection route and per-call metadata before including it in a direct-hub pilot. Do not infer its behavior from Codex CLI or ChatGPT desktop. |

MCP HTTP authorization is per request when enabled; the specification uses
OAuth bearer tokens and audience validation. The current host-wide shared key
is not an appropriate substitute for a source-scoped grant or individual
OAuth identity ([MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)).
The current hub's LAN HTTP/WS transport is plaintext. A private direct-client
grant must not be sent across that LAN in cleartext; use authenticated TLS, a
trusted tunnel, or a loopback-only local boundary before a private pilot,
including read-only inbox access. That
transport decision is part of the new authentication design, not a reason to
reuse the existing host key.
The Streamable HTTP facade must also validate `Origin` when present and reject
an invalid origin with HTTP 403, as required by the
[MCP transport specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).

On a disconnected client, a direct call cannot be accepted locally; the
product must return a clear network failure. A timed-out send may still have
committed, so the user must not blindly retry. Supporting exact recovery would
require a durable client-generated operation ID or a separately reviewed
server-side prepare/lookup protocol; an MCP request ID or a displayed model
argument is not automatically that durable identity.

## Options and recommendation

| Option | Benefit | Cost and limits | Recommendation |
| --- | --- | --- | --- |
| Replace daemon with hub MCP for all clients | One visible endpoint | Loses or reimplements local authority, offline queue, vendor hooks/wake and cross-session ownership; changes trust and network exposure | Do not use for the existing full client. |
| Add `/mcp` beside current hub API | Useful online-only access and simpler pilot setup | New per-source auth, exact capability/limitation labels, multi-client/version tests; cannot inherit the host key | Research as an **optional** product mode. |
| Keep daemon and let it expose local MCP/stdio or an authenticated local HTTP facade | Preserves current guarantees | Still installs/runs local component | Keep as the default CLI and reliable-delivery route. |

For the planned Claude Desktop experience, first compare two local-extension
bridges: one using a newly authorized hub JSON-RPC facade, the other using a hub
`/mcp` endpoint. Both need the same private grant, source binding and protected
transport; the latter adds an MCP server without removing the installed local
extension. The direct endpoint has clearer value only for a remote-MCP client
that needs no installed bridge and accepts online-only behavior.

Any daemonless **shared-source mode** must use a separate, explicitly labeled
profile/source with its own handle, inbox, receipts and retained history. It
must not adopt or split the existing daemon-owned profile, migrate pending
outcomes implicitly, or silently downgrade a per-conversation CLI session.
The current shared-source schema permits only Claude Desktop; CLI shared-source
use needs a separate protocol and consent design. A future direct mode would
have no per-chat targeting, no offline send admission and no automatic wake.
Before writes, require a private source grant, server-side source binding,
independent idempotency/outcome design and clear `offline`/`unknown` results.
A transport/auth prototype could start with synthetic data and nonmutating
introspection such as `list_topics`, including Origin rejection. An ordinary
MCP `inbox` listing leaves headers unread; `read` marks a served body read, and
explicit `ack` also marks it read. Hook presentation has its own receipt rules.
Those differences need an explicit direct-mode design. This is a
recommendation for a future PRD and architecture review, not authorization to
change the current hub or the native-client release plan.

The hub currently runs synchronous SQLite work on the same event loop as its
HTTP/WS handlers ([architecture](../../ARCHITECTURE.md)). Adding MCP traffic
there would add load to an existing availability boundary; it is not a
performance fix, and a pilot needs bounded requests and measured latency.

## Open decisions

1. Is online-only behavior acceptable as a **separate** mode, or must every
   client retain the current durable offline send/ack contract?
2. Should direct access remain local-LAN through a local extension, or is a
   public HTTPS/OAuth service intentionally in scope for Claude's cloud
   connector? The latter is a deployment/security decision, not an MCP toggle.
3. What source scope is acceptable for CLI direct mode? Current CLI identity
   requires per-conversation/root binding; a shared identity needs separate
   explicit consent and labels.
4. What exact outcome lookup can the client perform after a lost HTTP response
   without an install-local durable operation ID?

No production data, credentials, hub configuration, daemon or client plugin
was changed for this research.
