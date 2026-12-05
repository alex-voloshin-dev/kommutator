---
type: research-brief
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-04
sources:
  - "https://modelcontextprotocol.io/specification/2025-11-25/basic/transports"
  - "https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization"
  - "https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html"
  - "../../../spikes/evidence/2026-12-04-claude-desktop-authority.json"
  - "https://code.claude.com/docs/en/desktop#shared-configuration"
  - "https://code.claude.com/docs/en/env-vars"
  - "https://code.claude.com/docs/en/hooks"
  - "../../../packages/agentd/src/process.ts"
  - "../../../packages/agentd/src/ipc.ts"
  - "../../../packages/cli/src/codex.ts"
  - "https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop"
  - "https://support.claude.com/en/articles/11725091-when-to-use-desktop-and-web-connectors"
  - "https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md"
  - "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp"
  - "https://learn.chatgpt.com/docs/app"
  - "https://learn.chatgpt.com/docs/extend/mcp?surface=cli"
  - "https://learn.chatgpt.com/docs/windows/windows-app"
  - "https://learn.chatgpt.com/docs/hooks"
  - "https://learn.chatgpt.com/docs/app-server"
  - "https://developers.openai.com/plugins/deploy/connect-chatgpt"
  - "https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx"
  - "https://github.com/nodejs/node/blob/main/doc/api/net.md"
---

# Native client platforms and desktop applications

## Subsequent scope decision (December 4)

The user subsequently authorized implementation of Windows/macOS Claude CLI and Codex CLI,
and explicitly accepted one shared Windows Claude Desktop source across chats exposed to
that extension. The reviewed [PRD](prd.md), [technical design](tech-design.md) and
[ADR 006](adr-006-shared-desktop-source.md) supersede this research's earlier discussion-only
scope and requirement for a future shared-mailbox product decision. They do not change the
probe result: per-chat authority was not established. CLI conversation isolation remains
required; Desktop sharing is explicit, never an automatic authority-failure fallback.
The sections below retain the research-stage alternatives and evidence limits.

## Scope agreed at the research stage

Research and discussion only. First support native macOS and Windows **clients connected
to the existing hub**. Priorities are Claude Desktop, ChatGPT desktop and Codex desktop.
The first milestone is user-requested send/read/topics/boards; automatic idle wake is a
separate later stage. No hub port, network exposure, runtime, installed plugin or service
changes were made. The separate 0.20.0 release candidate is unaffected.

Native Windows and WSL are explicitly independent environments, even on one physical
computer. Each uses its own per-user/profile daemon, IPC, runtime lifecycle and local
state; Codex and Claude share only the daemon in their own environment. Both may run
simultaneously and connect independently to the existing hub. Neither launcher may
reuse or manage the other environment's daemon. Separate WSL distributions likewise
remain separate environments. This is an agreed requirement, not implemented support.

This is a proposal, not authorization to implement or a compatibility announcement.
At the research phase no PRD or technical design existed. The user subsequently authorized
detailed architecture; [the PRD](prd.md) now records requirements. Proposed platform order, CPU targets,
installation choices and fallback product modes below remain discussion decisions.
Evidence date is December 2, 2026; exact app builds and execution modes must be recorded
before capability claims. No native execution was performed in the initial December 2 research. Subsequent Windows
synthetic tests and user-reported December 4 application calls are recorded below; macOS
remains untested.

## Recommendation

Reuse the current per-user daemon and local MCP boundary, with native platform services
for process identity, private storage and IPC. Ship platform-specific runtime bundles and
thin application-specific installation wrappers. Keep the existing hub and its trusted-LAN
boundary. Start with a small identity/transport feasibility probe, then macOS Apple Silicon,
then native Windows x64. Intel Mac and Windows ARM64 are candidate follow-on targets,
not implicitly certified by an OS label. This order is an engineering recommendation:
macOS has more reusable code, while Windows has explicit missing primitives.

A second heavyweight Kommutator desktop application is not required for the initial
proposal. Prefer extension/plugin-led provisioning of the shared per-user runtime and a small
private setup flow, with no mandatory separate daemon installer;
a tray/menu application can be considered later for human notifications or diagnostics.
The shared daemon remains one instance per OS user, independent of how many apps launch MCP.
Packaging must ensure a single authoritative installation rather than competing bundled
copies silently replacing the daemon.

```mermaid
flowchart LR
  C["Claude Desktop extension"] --> M["Local MCP adapters"]
  O["ChatGPT / Codex local desktop session"] --> M
  M --> D["Shared per-user Kommutator daemon"]
  S["Private setup and platform runtime"] --> D
  D <-->|"Existing authenticated hub protocol"| H["Existing hub"]
```

The diagram is proposed deployment structure. It does not establish that every host
exposes trustworthy conversation identity or that a remote connector executes locally.

## What is already reusable, and what is missing

Source baseline: main `9711c9460fe6af8f6888cfeaaa34d6e9a381a837`.

| Area | Observed source evidence | Implication |
| --- | --- | --- |
| Shared client architecture | [Architecture](../../ARCHITECTURE.md); [paths](../../../packages/agentd/src/paths.ts), [IPC client](../../../packages/cli/src/ipc-client.ts) | Hub messages/boards/replay need no redesign merely for another client OS. |
| macOS process identity | [process.ts](../../../packages/agentd/src/process.ts) has a UTC-normalized non-Linux `ps` fallback; [exporter](../../../scripts/export-plugins.mjs) accepts Darwin/ARM64 | Useful starting point, not current packaged support or Desktop identity proof. |
| Native Windows process identity | `processStart` explicitly returns undefined on win32; [core](../../../packages/agentd/src/core.ts) requires birth evidence for Claude/Codex binding | Implement and qualify process creation identity; PID alone is insufficient. |
| Windows IPC | Pipe name exists in paths, but [ipc.ts](../../../packages/agentd/src/ipc.ts) still uses filesystem socket locks, chmod and unlink | Named-pipe path substitution alone cannot port the daemon. |
| Private state | [project-contexts.ts](../../../packages/agentd/src/project-contexts.ts) uses Unix ownership/modes, no-follow checks, directory sync and atomic replacement | Windows needs explicit ACL/reparse-point/locked-file/crash semantics, not disabled checks. |
| Distribution | [packager](../../../scripts/package-client-release.mjs) pins Linux x64; [hosted launcher](../../../plugins/hosted/codex/bin/launch) uses flock/GNU tools; [CI](../../../.github/workflows/release-check.yml) qualifies Linux | New native archives/launchers and platform CI are required, even where source can run. |
| Chat authority | [codex.ts](../../../packages/cli/src/codex.ts) requires authoritative per-call root metadata and rejects forks/conflicts | Recognition of a client name is not proof that its desktop mode supplies the required identity. |

Node documents Unix sockets on macOS and named pipes on Windows, with different lifetime
and path semantics. It does not make Kommutator's current authorization or recovery portable
by itself. Pipe ACLs, cross-user access and crash cleanup require explicit qualification.
[Node IPC documentation](https://github.com/nodejs/node/blob/main/doc/api/net.md).

Historical [macOS Claude Code evidence](../../knowledge/vendor-evidence-gates.md) and
[Codex root metadata evidence](../../knowledge/codex-root-identity.md) remain useful prior
art. They are not proof for Claude Desktop or all versions of OpenAI's desktop products.

## Application support is not one yes/no flag

| Requested application / surface | Documented integration basis | Still unproven for Kommutator |
| --- | --- | --- |
| Claude Desktop chat | Local MCP desktop extensions, including custom `.mcpb` installation | Trusted per-chat caller identity, multi-chat separation, exact bundled runtime compatibility |
| Codex desktop / current local ChatGPT Work desktop | Local MCP and shared Codex configuration; current docs route old Codex app pages to ChatGPT desktop | Exact installed build, per-call root metadata and lifecycle/trust behavior on each native OS |
| ChatGPT hosted/cloud mode, even when opened in a desktop UI | Server-backed tools or a separately supported tunnel path | Reachability, trusted caller identity, authority and permission model; not the local-client path |

Claude's local extension guide documents a simpler install/configuration flow, bundled
Node and secure handling of sensitive extension settings. Built-in Node is **not** evidence
that the host supplies pinned Node 26.13.0 or the required `node:sqlite` behavior. Probe it,
or use a reviewed platform bundle with the pinned runtime. MCPB supports binary/Node entry
points and platform configuration; pin the manifest revision before implementation.
[Local MCP](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop),
[MCPB manifest](https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md).

Claude explicitly distinguishes a Desktop extension from a plugin referencing local MCP:
the latter is documented for Cowork/Claude Code, not ordinary chat. Therefore the current
Claude Code plugin is not a claimed Desktop-chat installation route. Managed organization
extension policies also need their own onboarding check.
[Connector choices](https://support.claude.com/en/articles/11725091-when-to-use-desktop-and-web-connectors).

The current OpenAI desktop MCP documentation lists local STDIO and Streamable HTTP setup
and shared `~/.codex/config.toml` for desktop/CLI/IDE. Hosted web does not simply inherit
local configuration. Hence neither “ChatGPT desktop is always remote-only” nor “all desktop
modes can use our local daemon” is justified. Test the actual installed product/build/mode;
the old Codex app URL redirects to the current ChatGPT desktop guide.
[Desktop guide](https://learn.chatgpt.com/docs/app),
[MCP surface guide](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).
Windows-native execution and WSL2 are separate selectable environments; successful WSL
execution cannot certify native Windows. [Windows app](https://learn.chatgpt.com/docs/windows/windows-app).

Remote MCP is a different network boundary. A private LAN hub WebSocket is not an MCP
endpoint. Claude remote connectors originate in Anthropic's cloud; OpenAI's server-backed
plugin route uses a public endpoint or an explicit tunnel facility. Neither route should
silently expose this hub or receive its shared key. Cloud support needs a separate gateway,
authorization and session-authority design and is deferred from the local-client milestone.
[Claude remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
[OpenAI connection guide](https://developers.openai.com/plugins/deploy/connect-chatgpt).

## Identity is the go/no-go gate, even for pull-only access

Process identity protects local ownership, but is not chat identity. A shared MCP process,
OS account, transport connection, cwd, display name or a chat ID supplied by model arguments
must not silently become the authority for a desktop conversation. The [current root-identity contract](../../knowledge/codex-root-identity.md) makes this
a correctness requirement, not optional polish.

No trustworthy per-call Claude Desktop conversation contract was established in the reviewed
public documentation. This is an evidence gap, not proof of impossibility. OpenAI's existing
local root metadata needs a new versioned desktop probe; the earlier CLI observations
in the root-identity evidence do not validate another UI.

Probe two simultaneous chats, same project/cwd, shared MCP process, chat switching, resume,
app restart, missing/conflicting metadata and subagent/fork behavior. Also verify trusted
project binding for workspace-less chats and extension-cache cwd. The current Codex plugin
requires hook-produced context in [mcp.ts](../../../packages/cli/src/mcp.ts) and
[plugin-context.ts](../../../packages/cli/src/plugin-context.ts) before IPC binding.
Deferring delivery hooks does not eliminate registration/context bootstrap requirements;
a supported lifecycle hook or a newly designed equivalent must establish that authority.
Do not send production
messages or acknowledge real inboxes. If authority cannot be established, fail closed for
session-addressed tools. An installation-level mailbox would be a different product contract
requiring an explicit decision and separate design; it is not an automatic fallback.

Also inventory actual MCP revisions. The reviewed 2026-07-28 specification removes protocol
sessions and changes discovery, whereas older clients may still use initialization. Neither
transport session IDs nor self-reported client names should be promoted to chat authority.
Keep protocol compatibility tests separate from the Kommutator hub/daemon contract.
[MCP revision changelog](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx).

## Delivery levels and later work

| Level | User-visible result | Evidence required |
| --- | --- | --- |
| Pull — first milestone | Explicit send/read/topics/boards in the intended chat | Verified caller binding and real multi-chat demonstrations |
| Hook — optional later capability | Pending work appears on supported lifecycle/activity events | Actual hook invocation, exact-content trust and correct chat mapping |
| Human notification | User sees a badge/banner | Native UI evidence; does not establish model delivery/read |
| Native wake — separate stage | Correct idle chat starts a turn and receives the message | Supported endpoint, exact active UI thread, consent, DND/FYI and positive completion evidence |

OpenAI hooks have explicit trust/lifecycle semantics; switching conversation does not mean
SessionEnd, and subagent hook session_id can refer to the parent. App Server documents a
turn API for clients, but starting a separate server does not prove access to the installed
desktop's current UI thread. No private endpoint scraping, UI automation or global inbound
acceptance is proposed. [Hooks](https://learn.chatgpt.com/docs/hooks),
[App Server](https://learn.chatgpt.com/docs/app-server).

## Proposed onboarding and decisions for discussion

Target journey, not existing functionality:
1. Install the host's platform-specific extension/plugin through its supported UI.
   Prefer bundling or verified first-launch provisioning of the runtime; use a separate
   signed installer only if host/OS policy makes extension-led setup unsuitable.
2. Enter the existing hub address and key once in private setup; verify LAN reachability.
3. Complete the host's trust/consent flow and registration/context verification.
4. See the verified identity and topics, then send/read a synthetic test message.

No Git clone, global Node or manual JSON should be the normal consumer path. Exact packaging
(single extension versus small shared installer), signing identities, managed-device policy,
OS versions and available real test machines remain decisions before implementation.
Use per-user startup/lazy activation first; no administrative system service is assumed.

Suggested discussion choices: macOS ARM64 and Windows x64 first; retain independent chat
mailboxes as a requirement; no cloud gateway or idle wake in the first milestone. Detailed
requirements/security design follow the feasibility probes. Do not estimate dates or claim
support until those probes pass. Existing Linux regressions, 140/90-ms hook timers,
replay/CAS/receipt guarantees, private credentials and single-subnet policy remain intact.


## December 4 follow-up — observed shared extension versus Code-owned MCP

The user supplied six complete diagnostic outputs and clarified the UI modes: Code A/B/A
calls 1/2/3, then Chat A/B/A calls 4/5/6. All report one probe instance, win32/x64, Node
24.23.0 and MCP 2025-11-25. These are user-reported observations, not independently captured
wire frames; execution timestamps and refreshed app builds were not supplied.
[Normalized evidence](../../../spikes/evidence/2026-12-04-claude-desktop-authority.json).

Code calls had object-shaped `params._meta` without any allowlisted identity field. Chat
calls did not have object-shaped `params._meta`. The probe cannot distinguish absent/null/
primitive/array metadata in the latter case, or inspect unknown fields in the former.
The earlier conversational shorthand “no metadata” was too strong. Same instance and
counters support a shared observer across all four reported conversations, not per-chat
ownership. Model prose attributing this to `remote-devices` does not establish the routing
mechanism or a component that removed metadata. Source: [probe projection](../../../spikes/native-desktop-probe/server.mjs).

### Code has a separate documented route worth testing

The Desktop reference distinguishes shared Chat-app MCP configuration from Code's
`~/.claude.json`/project `.mcp.json` and shared Code hooks/settings. The documented
`CLAUDE_CODE_SESSION_ID` exists in stdio MCP children, but remains the spawn-time value;
`--continue` or interactive resume can leave it different from the current conversation.
Hook input supplies `session_id`; it is not automatically bound to a shared MCP request.
[Desktop configuration](https://code.claude.com/docs/en/desktop#shared-configuration),
[environment contract](https://code.claude.com/docs/en/env-vars),
[hook input](https://code.claude.com/docs/en/hooks#common-input-fields).

Recommendation: test a separately named **Code-owned project stdio MCP**, without routing
through the installed Chat extension. Use two disposable local Code conversations in the
same synthetic project. Correlate allowlisted startup environment and lifecycle-hook IDs
with an experiment-local HMAC key, process birth and ancestry. No environment dump, raw
conversation IDs, transcripts, prompts or hub key should be collected. The old metadata
probe alone cannot perform this correlation and must not be silently repurposed.

The gate requires distinct owners across A/B, correct A/B/A attribution, and correct
retirement/rebinding after clear/resume/reload/close; stale or conflicting state must fail
closed. Separate process instances alone are insufficient. A key shared for this experiment
is a new private-state surface requiring reviewed handling and cleanup. Run native Windows
and WSL as distinct cells. Windows process primitives remain separately unqualified.
Do not activate the production plugin or register synthetic owners on the working hub.

### Chat remains an authority gap

For the observed shared Chat extension, no usable per-conversation binding was established.
Changing the MCP process's environment, inventing an ID in model arguments, using the most
recent hook, transport session, or account identity cannot distinguish concurrent callers
on this shared route. The app-specific contract must bind each request to the intended chat.
This conclusion is bounded to the observed route, not a proof of impossibility in all APIs.
A user-selected installation mailbox or manually carried capability would change the product
and threat model; neither is an automatic fallback for existing session-addressed tools.

Prioritize the Code-owned diagnostic route, then ask the vendor for a supported Chat
conversation/lifecycle contract. Keep ordinary Chat session-addressed support unqualified
until such a contract and negative tests exist. No production implementation or change to
existing authority, receipts, queue state or service configuration follows from this research.


### Chat alternative for discussion: a user-operated panel

HTTP transport and OAuth do not fill the conversation gap: an MCP transport session
identifies a client/server interaction, while authorization grants resource-owner access.
Neither specification promises one authenticated Claude conversation per connection.
[Transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports),
[authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).

[MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html)
provides a possible user-interface route. A human-operated panel with an explicitly delegated
seat is an alternative product, not an automatically identified Claude session. A protected
view capability would require its own scoping, consent, revocation, replay and multi-view
isolation design. App-only visibility alone is not authorization; a credential in model
arguments remains copyable. This alternative must not silently become a shared mailbox.

Before designing that panel, inspect only the negotiated UI-capability boolean/version and
metadata presence/type in a separately reviewed probe revision. The current observer does
not expose initialization capabilities; no MCP App rendering, per-view isolation or Chat
support is established by the six tool results. A synthetic view test, if supported, should
use ephemeral counters and explicit human clicks, with no hub credential or real messages.

The vendor question is precise: does a local Chat extension receive a documented trusted
per-call conversation/root identifier, with lifecycle/retirement, fork semantics and project
binding? Do not infer this from window titles, request ordinals, account login, transport
sessions or private app storage. This research recommends the Code-owned probe first;
any Chat panel remains a separate proposal requiring discussion and security design.
