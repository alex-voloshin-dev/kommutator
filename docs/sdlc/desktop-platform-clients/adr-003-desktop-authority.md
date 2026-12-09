# ADR 003: Qualified desktop chat authority before session admission

Status: proposed; prior technical review complete. The per-conversation CLI contract
remains applicable. The Windows Desktop exclusion is superseded only for the explicit
shared-source mode in [ADR006](adr-006-shared-desktop-source.md); native qualification
remains pending.

## Context

Several chats can share an application process, MCP process and cwd. MCP support alone
does not establish per-chat identity, project context or lifecycle. The current Codex
contract uses trusted per-call metadata and hook-produced context; Claude Code uses
owner-scoped generation authority. Neither proves Claude Desktop chat compatibility.

## Decision

Select an explicit adapter for each qualified application/build/mode. Admit a chat only
when its per-call conversation evidence, owner/lifecycle evidence and project bootstrap
are all valid. Maintain a separate pinned IPC connection per identity; fail closed on
missing/conflicting evidence. Keep conversation, process, profile and transport identity
as different concepts. Unsupported conversation-mode cells expose diagnostics rather than silently selecting a
shared mailbox. ADR006 adds a separately selected, explicitly shared Windows Desktop mode.

Preserve existing vendor CLI authority contracts. A local desktop adapter may map to an
existing public vendor value only after qualification and without bypassing identity.
This original conversation-only decision did not imply a hub Vendor change. ADR006 now
requires a coordinated public shared-scope/source-kind extension for that separate mode,
retaining the wire vendor enum exclusively behind dedicated authenticated admission.
Unknown app-specific conversation continuity remains
a no-go until established; do not expose private endpoint scraping or model-selected IDs.

## Alternatives considered

- **One mailbox per installed extension:** straightforward for hosts without chat IDs,
  but changes the product and mixes roles/subscriptions/private history. Requires a
  separate user decision and design; that decision was supplied on December 4 and is
  specified by ADR006. It remains prohibited as an automatic conversation fallback.
- **PID/cwd/client-name as chat identity:** available in many hosts but cannot distinguish
  concurrent chats and repeats historical identity failures. Rejected.
- **Model-supplied chat ID or name:** convenient but gives untrusted tool arguments
  authority to select another session. Rejected.
- **Private app-server/UI automation:** could reach more modes, but lacks a supported
  identity contract and exceeds pull-only scope. Deferred, not assumed available.

## Consequences

A requested application may remain unsupported while another qualified cell ships.
Pull-only access still needs lifecycle/context bootstrap; deferring wake does not remove
identity requirements. Native GUI evidence is required for exact modes. See
[authority design](tech-design.md#6-conversation-authority-and-explicit-shared-desktop-authority).
