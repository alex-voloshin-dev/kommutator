---
type: prd
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-02
goals:
  - "G1: Native macOS and Windows clients exchange messages through the existing hub."
  - "G2: Each qualified desktop chat has an independently verified identity and project context."
  - "G3: Installation and ordinary use require no Git, global Node or manual configuration-file editing."
  - "G4: Multiple applications share one daemon per user/profile within an environment."
  - "G5: Native Windows and each WSL environment operate simultaneously and independently."
  - "G6: Updates and recovery preserve durable work and the current security contracts."
non_goals:
  - Native hub installation or changes to hub network exposure
  - Idle model wake, unsolicited turns, tray notifications or UI automation
  - Cloud or remote MCP gateway and installation-level shared mailbox fallback
  - Cross-environment daemon unification or shared Windows and WSL mutable state
  - Automatic support claims for untested app modes, OS versions or CPU architectures
  - Fixing all historical availability, registration or IPC incidents
metrics:
  - "M1: Every released support cell has a complete versioned native acceptance record."
  - "M2: Zero identity, project, receipt or authorization isolation violations in the acceptance suite."
  - "M3: Every qualified normal onboarding route completes without Git, global Node or manual JSON/TOML editing."
  - "M4: Singleton and coexistence scenarios produce exactly one state-writing daemon per environment/user/profile."
  - "M5: Recovery tests preserve all admitted work and replay identities without automatic resend of unknown operations."
acceptance:
  - "A1: Qualified native GUI cells complete explicit send, read, topics and board operations through the existing hub."
  - "A2: Multi-chat and lifecycle tests preserve verified identity and reject missing or conflicting authority."
  - "A3: Extension-led onboarding reports readiness or an actionable supported failure without exposing secrets."
  - "A4: Concurrent application launches share one daemon, and one application's exit leaves others usable."
  - "A5: Windows and WSL exchange messages concurrently with independent restart, update, configuration and state."
  - "A6: IPC and private state deny another unprivileged OS user and reject unsafe filesystem substitutions."
  - "A7: Upgrade, crash and offline tests retain unknown outcomes, replay keys and durable state."
  - "A8: Every release includes version-matched support, installation, recovery and limitation documentation."
---

# Native desktop clients — product requirements

## Context and authority

This PRD derives from the reviewed [research brief](research-brief.md), the user's desktop
priorities and the explicit [Windows/WSL decision](../../knowledge/windows-wsl-daemon-isolation.md).
The user has now authorized detailed requirements and architecture work. This document
is not evidence of implementation, native testing or permission to change working services.
No native macOS/Windows GUI probes have been performed for this feature.

Today the client architecture is a local MCP boundary and shared daemon connected to an
existing authenticated hub. Source portability and an application advertising MCP do not
establish safe desktop-chat support. The first product milestone must preserve that
boundary while making native installation and explicit collaboration usable.

A support **cell** is an exact application/build, execution mode, OS/build, CPU architecture,
MCP revision and integration package version. Claude Desktop, ChatGPT desktop and Codex
desktop are priority families, not blanket claims across every mode with those names.
Hosted/cloud execution is excluded even when its UI is a desktop application.

## Users and intended experience

A user installs the appropriate extension/plugin using the application's supported UI,
completes trust prompts, enters the existing hub address/key in private setup, and sees
whether this chat is registered. They can then ask it to join a topic, send a message,
read replies or inspect/update a shared board. The ordinary path does not require a
terminal, a Git checkout, global Node or manual configuration-file editing.

The same user may run Claude and Codex simultaneously. Within one environment they
share a daemon, while each verified chat retains its own role, subscriptions, receipts
and authorization. On one physical computer, native Windows and WSL remain separate
clients of the hub, each with its own daemon. Starting or updating either must not
silently discover, control or replace the other's runtime.

## Requirements and acceptance matrix

| ID / goals | Requirement and user story | Acceptance evidence |
| --- | --- | --- |
| R1 / G1 | As a desktop user, I can explicitly request collaboration against my existing hub. | In each released cell, actual GUI chats perform direct and topic send/read, membership changes, board read and CAS update; cross-host exchange uses synthetic data. A stale CAS is rejected. |
| R2 / G2 | As a user of multiple chats, I can trust that actions belong to the intended chat. | Two simultaneous chats sharing project/cwd and, where applicable, an MCP process have distinct hub identities. Switching, resume, app restart and process replacement never reuse another chat's authority. Missing/conflicting authority and unsupported forks are rejected. |
| R3 / G2 | As a user without a repository workspace, I receive an honest project-context outcome. | Each qualified cell documents and tests a trusted project-context bootstrap or explicitly excludes that workspace mode. Extension-cache cwd, inherited IDs and model-supplied IDs cannot silently select another project's authority. |
| R4 / G3 | As a new user, I can install and configure without developer tools. | A clean user profile completes the documented route through supported host UI and private setup with no Git/global Node/manual JSON/TOML. The flow verifies the actual daemon and chat binding rather than only file installation. |
| R5 / G3 | As a managed-device user, I understand why setup is unavailable. | Denied extension policy, unsupported host/runtime, failed trust and unreachable hub produce distinct actionable states. No policy bypass, automatic trust approval or exposure of credentials is offered. |
| R6 / G4 | As a multi-app user, I do not manage competing daemons. | Concurrent cold launches of at least two application clients result in exactly one state-writing daemon for that environment/user/profile. Losing contenders connect or report failure within the reviewed design's explicit launch deadline, fixed before qualification and checked against recorded completion times. Closing/uninstalling one wrapper leaves other installed clients usable. |
| R7 / G5 | As a Windows and WSL user, I can use both at once. | Native Windows and a WSL distribution simultaneously exchange synthetic messages through the same hub under distinct sessions. Restart/update each independently while the other remains usable; no shared mutable database, singleton collision or cross-environment shutdown occurs. Repeat with two WSL distributions, checking distinct sessions/state and independent restart/update for each. |
| R8 / G6 | As a local user, my credentials and private state are not exposed to another OS user. | A second unprivileged account is denied IPC and private-state access. Unsafe link/reparse substitutions and malformed IPC are contained; credentials are absent from normal stdout, diagnostics and published artifacts. |
| R9 / G6 | As an existing user, an extension update cannot damage another client's runtime or pending work. | Mixed wrapper/runtime versions negotiate compatibility. Concurrent update/crash tests admit no competing state writers, silently downgraded schema or deletion of admitted work. The active runtime does not depend on a removable vendor plugin-cache path. |
| R10 / G6 | As a user experiencing hub failure, I can distinguish setup, registration and uncertain operation outcomes. | An already-qualified registered owner follows retained operation/outbox semantics; a new or missing registration may require the hub and reports that limit. Lookup/reconnect never implicitly resends an unknown send or ack. |
| R11 / G1–G6 | As a consumer, I know exactly what is supported and how to recover. | Each released cell includes version-matched installation, update, recovery, uninstall and limitations plus evidence links. Unqualified cells are explicitly unsupported; a successful Linux or WSL test is not labeled native Windows evidence. |

## Capability and authority requirements

R2 and R3 are release gates even for pull-only access. Local process ownership, OS account,
MCP connection/session, display name and repository cwd do not establish conversation
authority. A host integration must provide a qualified authority path for each call and
its project context; current lifecycle bootstrap requirements do not disappear when
activity delivery hooks are deferred.

If a selected app/mode cannot supply this authority, session-addressed tools fail closed
with an actionable unsupported explanation. The cell remains unqualified. A single
installation-level mailbox is a different product: it requires a separate user decision,
requirements and security design, and must not appear as a silent compatibility fallback.

The first milestone must not initiate an unsolicited model turn. Human notifications,
hook delivery and native idle wake are different capabilities with independent evidence.
No private endpoint scraping, UI automation or global Claude inbound acceptance is allowed.

## Environment, lifecycle and update boundaries

The singleton scope is environment plus OS user plus configured profile. Windows and
each WSL distribution maintain independent runtime selection, configuration, IPC endpoint,
local database and lifecycle ownership, even when the physical hostname is the same.
Applications within one scope reuse its daemon. Another OS user or explicitly separate
profile does not join it implicitly. Native launch failure must not fall back to WSL,
and WSL launch failure must not fall back to the Windows daemon.

The default consumer path is extension-led provisioning of a reviewed shared runtime.
A separate installer is an allowed design alternative only when host/OS policy requires
it; it must have an explicit user-facing flow rather than becoming an undocumented setup
prerequisite. The detailed design selects launch, singleton and update mechanisms.

Per-user lazy launch is sufficient for this milestone. No administrator-level system
service or always-on startup-at-login promise is required. If startup-at-login is later
selected, it needs its own consent, lifecycle and acceptance evidence.

Installation, successful process start and compatible transport do not by themselves
mean that this chat is registered or the hub is available. Status/setup must distinguish
these states and show the actual versions used. Unsupported/mismatched clients must not
replace a newer shared daemon merely to make themselves compatible.

Ordinary updates coordinate active ownership and state transitions across all clients in
the scope. Crashes and interrupted updates preserve recoverable evidence. Never restore
an older database or downgrade its reader after new work is admitted; compatible recovery
or fix-forward is required. Uninstalling a wrapper must not delete shared state or stop
unrelated clients. Destructive removal of retained state is outside ordinary uninstall.

## Data and compatibility invariants

The existing hub remains unchanged in deployment and exposure. Do not treat its LAN
WebSocket as a remote MCP endpoint, broaden CIDR access or export the hub key to a cloud
connector. The trusted-LAN security boundary remains a limitation, not internet readiness.

Preserve `ipc.hello` binding, daemon-derived caller identity, hub-derived authorship,
membership, board CAS, replay keys and transaction-scoped sequences. Unknown is not proof
of non-admission or non-commit; confirmed send is not proof of reading. Socket write/close
cannot mark messages read. Explicit ack and served content retain current receipt rules.
Existing DND/FYI/hop rules remain intact even though native wake is deferred.

No timers are relaxed for portability: retain 140 ms hook entrypoint and 90 ms IPC budgets,
with the existing temporary full-process threshold strictly below 300 ms and 200 ms target.
New recovery contracts must be recorded in DESIGN §19 before implementation, with protocol
documentation and executable schemas reconciled where behavior changes.

## Measurement and qualification

For M1, publish a checklist for every released cell identifying exact versions, test host,
artifact hashes, fixture/procedure and observed outcome for R1–R11. A cell is qualified
only when all applicable requirements pass; exclusions must remove the unsupported mode
from the advertised cell rather than waiving identity or privacy requirements.

For M2 and M5, the acceptance corpus must include simultaneous chats, same-project chats,
resume, missing/conflicting/fork authority, process/PID replacement, offline operation,
lost replies, stale CAS, crash/restart and interrupted upgrade. Record expected admitted
operation IDs and compare retained state/results after recovery; never infer safety from
an empty log. Any isolation violation or lost admitted work blocks the affected release.

For M3, observe clean-profile onboarding in the actual GUI for each installation route.
Record steps and failure recovery; the zero-developer-tools requirement applies to the
normal qualified route. No unsupported numeric time-to-install target is asserted before
these observations. Administrative enterprise deployment is a separate optional route.

For M4, repeat concurrent cold launch, daemon restart and mixed-client update tests with
versioned process/ownership evidence. Observe exactly one writer per scope and preserve
Windows/WSL separation during the same test window. Synthetic CI supplements, not replaces,
native GUI execution and cross-user access checks.

## Assumptions, exclusions and delivery

- Initial engineering targets are proposed macOS ARM64 and Windows x64. Exact minimum OS
  versions, test hardware and app builds remain open until a qualified support matrix exists.
- Intel Mac and Windows ARM64 are later candidate cells, not implied by the platform label.
- Existing hub credentials and network reachability are supplied through private setup;
  cloud gateway, per-host credential redesign and native hub deployment are excluded.
- Release passing cells independently; one unavailable application does not justify unsafe
  fallback or prevent release of unrelated qualified cells.
- Official vendor catalog approval, native idle wake, tray UI, Windows/WSL unification and
  historical availability repairs are outside this milestone.
- Existing day-long delivery, physical subnet allow/deny and unattended hub reboot gates
  remain open unless independently executed; feature smoke tests do not satisfy them.
- Releases follow the maximum-one-per-America/New_York-day policy, accumulated at day's end.
  This PRD and its review do not publish a release or authorize a live service change.

Detailed architecture must map R1–R11 to components, decisions, failure handling and tests.
The [implementation sequence](plan.md) must then be reconciled with that reviewed design.
