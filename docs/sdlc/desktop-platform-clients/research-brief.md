---
type: research-brief
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-02
sources:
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

## Scope agreed with the user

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
before capability claims. No native macOS or Windows execution was performed here.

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
