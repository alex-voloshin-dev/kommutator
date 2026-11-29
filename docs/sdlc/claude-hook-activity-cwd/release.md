---
type: release
feature: claude-hook-activity-cwd
status: draft
version: 0.19.2
changelog:
  - "Retain verified Claude SessionStart context when activity hooks report another working directory."
breaking: []
---
# Kommutator 0.19.2 candidate

Not published or deployed. Non-SessionStart Claude plugin hooks project only the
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
smoke and synthetic exported E2E. Public installation and rollout remain pending.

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
