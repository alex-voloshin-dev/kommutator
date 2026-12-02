# ADR 003: Qualified desktop chat authority before session admission

Status: proposed; technical review complete. Native qualification and implementation
authorization remain pending.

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
as different concepts. Unsupported cells expose diagnostics rather than a shared mailbox.

Preserve existing vendor CLI authority contracts. A local desktop adapter may map to an
existing public vendor value only after qualification and without bypassing identity.
No new hub Vendor enum or hub upgrade is implied. Unknown app-specific continuity remains
a no-go until established; do not expose private endpoint scraping or model-selected IDs.

## Alternatives considered

- **One mailbox per installed extension:** straightforward for hosts without chat IDs,
  but changes the product and mixes roles/subscriptions/private history. Requires a
  separate user decision and design; not a fallback.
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
[authority design](tech-design.md#6-desktop-authority-and-project-bootstrap).
