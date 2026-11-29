---
type: release
feature: claude-hook-activity-cwd
status: released
version: 0.19.2
changelog:
  - "Retain verified Claude SessionStart context when activity hooks report another working directory."
breaking: []
---
# Kommutator 0.19.2

Published and locally deployed on 2026-11-29 after the announced 01:00 UTC
window. Non-SessionStart Claude plugin hooks project only the
verified recorded cwd and existing owner generation into their fresh hello.
Current identity, explicit project assertions, endpoint/token and policy fields
remain current. SessionStart, manual hooks, Codex and daemon fences are unchanged.
Payload-directory conflict inspection is retained, so an actual conflicting manual
integration in the activity directory can still suppress a hook.

A real hook/journal/Unix IPC/daemon/hub fixture reproduces the original rejection
at activity cwd B while recorded-context MCP at A succeeds. The matching-cwd and
wrong-conversation/stale-generation controls distinguish the path. This does not
prove the cause of historical remote report 550 without original payload evidence.

Independent architecture, correctness, security and external reviews approved.
QA added accepted-policy and unprepared SessionEnd controls and strengthened
remote-generation checks. Ordered build/typecheck and 993 workspace tests passed:
41 protocol, 222 hub, 329 agentd, 401 CLI. The new fixture contains 16 cases.
Final packaged external review approved without findings. The full local release
gate passed: 993 workspace and 163 script tests, audit, integrity, clean-PATH
smoke and synthetic exported E2E. Public archive verification and clean real Claude/Codex installation probes
passed; local rollout passed the checks below.

Initial fixture assumptions about wrong-conversation observation fields,
SessionStart rejection phase and SessionEnd preflight retirement were corrected
against observed behavior; the logs and implementation record preserve those
failures. No runtime check, timeout or assertion was weakened to hide a failure.

## Not validated

This is controlled real IPC and synthetic vendor ownership, not a real model
conversation or native idle wake. Remote fleet hook payloads and live remote
installation have not been verified. Historical availability, registration and IPC
causes remain open; no unknown operation is resent or disposed. Runtime contract 4,
daemon schema 6, hub schema 8 and internal hook deadlines 140/90 ms are unchanged.
Physical subnet, unattended reboot and day-long delivery gates remain open.

## Published artifact

Immutable release/tag: bda01aaf3ebad7e340abb771f317a8d267dbd8d9. PR #45 merged
after matching assets became publicly available. The tag and assets must not be
replaced. Linux archive SHA-256:
`7f9ffbed44e341c5075e7c7b77f97ab7a9190b49e9c721927f1d5064a5a7d85e`.
Claude ZIP SHA-256:
`2bef83683ac9961fb3b75d31c91be947a5d7aa4a65d6b82fdeb7d82a5adb4ff9`.

The change is in executed plugin hooks: updating only the daemon or MCP does not
activate an old loaded hook. Use supported client plugin activation and verify
a successful activity hook/header delivery; attempted-only is not success.
If old hook wiring remains, resume with updated trusted hooks. No global inbound
accept setting, manual authority edits or hook replay is required.

## Verified local rollout

Ordinary pinned updater completed without manual reconciliation. The hub started
01:01:15 UTC and is healthy. Daemon PID 3751165 and actually loaded Codex MCP are
0.19.2, contract 4, connected with active caller and preserved role/topics. Current
and VACUUM INTO backup databases have schemas 6/8 and pass quick_check; hub
indexes are present. Blocked rows 644/936/941 retain parameters and errors, no
dispositions occurred, and aggregate health remains degraded. Checkpoint is
idle/appliedVersion 0.19.2 and the deployment timer is active.

Both installed plugin files are 0.19.2. Hook activation is NOT established:
local Codex thread inventory reports five trusted hooks while cwd inventory
reports the same five modified. No trust was changed; separate user approval is
pending. Old successful observations predate the new deployment. Live Claude MCP
and remote clients are not automatically updated. Release/rollout announcement:
74013842-e160-417d-976b-7ee2441f4680.

## Bounded availability observation

The 900-second observer completed normally at 01:06:34 UTC: 90 loopback probes,
all expected HTTP 401, no sampled failures. There were 59 samples on 0.19.1 and
31 on 0.19.2, spanning the planned cutover. This is unauthenticated sampled
transport availability, not authenticated storage readiness, continuous service
availability or day-long message-delivery acceptance. No historical outage cause
is established by a successful window. See the versioned observation evidence.
