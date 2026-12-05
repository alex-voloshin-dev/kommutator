---
type: prd
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-04
goals:
  - "G1: Native macOS and Windows clients exchange messages through the existing hub."
  - "G2: Each qualified CLI conversation has an independently verified identity and project context."
  - "G3: Installation and ordinary use require no Git, global Node or manual configuration-file editing."
  - "G4: Multiple applications share one daemon per user/profile within an environment."
  - "G5: Native Windows and each WSL environment operate simultaneously and independently."
  - "G6: Updates and recovery preserve durable work and the current security contracts."
  - "G7: Explicitly opted-in Windows Claude Desktop clients collaborate as one clearly labeled shared source per configured installation/profile."
non_goals:
  - Native hub installation or changes to hub network exposure
  - Idle model wake, unsolicited turns, tray notifications or UI automation
  - Cloud or remote MCP gateway and automatic fallback from conversation identity to a shared source
  - Per-chat identity, privacy or targeted delivery within the explicitly shared Desktop source
  - Cross-environment daemon unification or shared Windows and WSL mutable state
  - Automatic support claims for untested app modes, OS versions or CPU architectures
  - Fixing all historical availability, registration or IPC incidents
metrics:
  - "M1: Every released support cell has a complete versioned native acceptance record."
  - "M2: Zero violations of CLI conversation isolation, shared-source scope or cross-profile authorization in the acceptance suite."
  - "M3: Every qualified normal onboarding route completes without Git, global Node or manual JSON/TOML editing."
  - "M4: Singleton and coexistence scenarios produce exactly one state-writing daemon per environment/user/profile."
  - "M5: Recovery tests preserve all admitted work and replay identities without automatic resend of unknown operations."
  - "M6: Every shared-source identity/status/dashboard view identifies the shared scope; two-chat tests observe the documented common state with no per-chat attribution claim."
acceptance:
  - "A1: Qualified native Claude CLI and Codex CLI cells, and opted-in Windows Claude Desktop shared-source cells, complete explicit send, read, topics and board operations through the existing hub."
  - "A2: CLI multi-conversation and lifecycle tests preserve verified identity; Desktop shared-source tests preserve explicitly authorized source scope. Missing or conflicting authority fails closed in either mode."
  - "A3: Extension-led onboarding reports readiness or an actionable supported failure without exposing secrets."
  - "A4: Concurrent application launches share one daemon, and one application's exit leaves others usable."
  - "A5: Windows and WSL exchange messages concurrently with independent restart, update, configuration and state."
  - "A6: IPC and private state deny another unprivileged OS user and reject unsafe filesystem substitutions."
  - "A7: Upgrade, crash and offline tests retain unknown outcomes, replay keys and durable state."
  - "A8: Every release includes version-matched support, installation, recovery and limitation documentation."
  - "A9: Shared Desktop opt-in, project selection, common receipts, concurrent use, reconnect and revocation are qualified without weakening CLI identity or exposing another profile."
---

# Native CLI and Desktop clients — product requirements

## Context and authority

This PRD derives from the reviewed [research brief](research-brief.md), the user's desktop
priorities and the explicit [Windows/WSL decision](../../knowledge/windows-wsl-daemon-isolation.md).
The user authorized implementation on December 4: prioritize Claude CLI and Codex CLI on
native Windows and macOS, and add Windows Claude Desktop with one intentionally shared
source across chats. This explicitly replaces the earlier prohibition of a shared-source
product mode; it does not authorize silent identity fallback in existing CLI integrations.
This document is not evidence of implementation or qualification. The user-reported
[Windows Code/Chat probe](../../../spikes/evidence/2026-12-04-claude-desktop-authority.json)
observed a shared extension process, not authenticated per-chat identities. macOS remains
unqualified.

Today the client architecture is a local MCP boundary and shared daemon connected to an
existing authenticated hub. Source portability and an application advertising MCP do not
establish safe desktop-chat support. The first product milestone must preserve that
boundary while making native installation and explicit collaboration usable.

A support **cell** is an exact application/build, execution mode, OS/build, CPU architecture,
MCP revision and integration package version. The first cells are Claude CLI and Codex CLI
on Windows x64 and macOS ARM64, plus Windows x64 Claude Desktop in explicit shared-source
mode. ChatGPT/Codex desktop, macOS Claude Desktop and other architectures remain later
cells. Hosted/cloud execution is excluded even when its UI is a desktop application.

## Users and intended experience

A user installs the appropriate extension/plugin through the host's supported UI or CLI
command, completes trust prompts, enters the existing hub address/key in private setup,
and sees the registered CLI conversation or explicitly shared Desktop source. They can
then ask it to join a topic, send a message, read replies or inspect/update a shared board.
The ordinary path does not require a Git checkout, global Node or manual configuration-file
editing; using the vendor CLI and its documented install command is expected for CLI cells.

The same user may run Claude and Codex simultaneously. Within one environment they
share a daemon, while each verified CLI conversation retains its own role, subscriptions,
receipts and authorization. The opted-in Desktop source has one common identity, name, role,
project, subscriptions, inbox, receipts and operation history for all chats using that source.
It does not promise privacy or attribution between those chats, and a read in one can clear
the shared unread state for the others. On one physical computer, native Windows and WSL remain separate
clients of the hub, each with its own daemon. Starting or updating either must not
silently discover, control or replace the other's runtime.

## Requirements and acceptance matrix

| ID / goals | Requirement and user story | Acceptance evidence |
| --- | --- | --- |
| R1 / G1 | As a native client user, I can explicitly request collaboration against my existing hub. | In each released cell, actual CLI conversations or opted-in Desktop chats perform direct and topic send/read, membership changes, board read and CAS update; cross-host exchange uses synthetic data. A stale CAS is rejected. |
| R2 / G2 | As a user of multiple CLI conversations, I can trust that actions belong to the intended conversation. | Two simultaneous CLI conversations sharing project/cwd and, where applicable, an MCP process have distinct hub identities. Switching, resume, app restart and process replacement never reuse another conversation's authority. Missing/conflicting authority and unsupported forks are rejected. No failing CLI binding is retried as a shared Desktop source. |
| R3 / G2, G7 | As a user without a repository workspace, I receive an honest project-context outcome. | Each qualified CLI cell documents and tests a trusted project-context bootstrap or explicitly excludes that workspace mode. The shared Desktop source requires an explicitly configured project; extension-cache cwd, inherited IDs and model-supplied IDs cannot select or switch its project. A change follows an explicit local operator flow and cannot silently retarget pending work. |
| R4 / G3 | As a new user, I can install and configure without developer tools. | A clean user profile completes the documented route through supported host UI/CLI installation and private setup with no Git/global Node/manual JSON/TOML. The flow verifies the actual daemon and selected authority mode binding rather than only file installation. |
| R5 / G3 | As a managed-device user, I understand why setup is unavailable. | Denied extension policy, unsupported host/runtime, failed trust and unreachable hub produce distinct actionable states. No policy bypass, automatic trust approval or exposure of credentials is offered. |
| R6 / G4 | As a multi-app user, I do not manage competing daemons. | Concurrent cold launches of at least two application clients result in exactly one state-writing daemon for that environment/user/profile. Losing contenders connect or report failure within the reviewed design's explicit launch deadline, fixed before qualification and checked against recorded completion times. Closing/uninstalling one wrapper leaves other installed clients usable. |
| R7 / G5 | As a Windows and WSL user, I can use both at once. | Native Windows and a WSL distribution simultaneously exchange synthetic messages through the same hub under distinct sessions. Restart/update each independently while the other remains usable; no shared mutable database, singleton collision or cross-environment shutdown occurs. Repeat with two WSL distributions, checking distinct sessions/state and independent restart/update for each. |
| R8 / G6 | As a local user, my credentials and private state are not exposed to another OS user. | A second unprivileged account is denied IPC and private-state access. Unsafe link/reparse substitutions and malformed IPC are contained; credentials are absent from normal stdout, diagnostics and published artifacts. |
| R9 / G6 | As an existing user, an extension update cannot damage another client's runtime or pending work. | Mixed wrapper/runtime versions negotiate compatibility. Concurrent update/crash tests admit no competing state writers, silently downgraded schema or deletion of admitted work. The active runtime does not depend on a removable vendor plugin-cache path. |
| R10 / G6 | As a user experiencing hub failure, I can distinguish setup, registration and uncertain operation outcomes. | An already-qualified registered owner follows retained operation/outbox semantics; a new or missing registration may require the hub and reports that limit. Lookup/reconnect never implicitly resends an unknown send or ack. |
| R11 / G1–G7 | As a consumer, I know exactly what is supported and how to recover. | Each released cell includes version-matched installation, update, recovery, uninstall and limitations plus evidence links. Unqualified cells are explicitly unsupported; a successful Linux or WSL test is not labeled native Windows evidence. |
| R12 / G7 | As a Windows Claude Desktop user, I can deliberately use a common collaboration source when chat separation is unnecessary. | Before registration, private setup requires explicit opt-in describing shared name, role, project, topics, inbox, receipts and operation history. Without opt-in no shared registration occurs. Two chats perform A/B/A operations under the same hub source. The source is distinct from CLI conversations and other profiles. |
| R13 / G7 | As a user and peer, I can see that this is a shared source rather than one verified conversation. | `whoami`, status, session listings and the dashboard label the authority mode as shared Desktop scope. Documentation and setup state that any chat with access to this extension, including another mode that receives it, may act as this source; no individual chat is named as the authenticated sender. |
| R14 / G6, G7 | As a shared-source user, I understand common unread state and concurrent changes. | Serving content or explicit ack from A advances the same source receipt state observed by B; it does not prove B or a human read it. Name/role/topic changes from either chat affect the source as a whole. Concurrent board updates retain CAS behavior and every admitted operation retains its own replay identity. No per-chat private inbox or targeted wake is advertised. |
| R15 / G6, G7 | As a shared-source user, I can reconnect or revoke access without losing uncertain work. | Closing one chat does not retire the common source used by another. Qualified extension/daemon restart restores the authorized source and retained outcomes without resend. Explicit local revocation denies new operations from stale clients; retained pending/unknown work remains inspectable under the reviewed recovery contract, not silently deleted, reassigned or claimed undelivered. |
| R16 / G6, G7 | As a profile owner, I can limit the common source to its authorized local integration. | Shared mode is bound to the explicitly configured installation/profile and protected local integration credentials or equivalent verified authority. Another OS user, another profile and an unbound local caller are rejected; a model-supplied label or CLI binding failure cannot grant shared-source access. Qualification includes negative cases and explicit source/profile separation. |

## Capability and authority requirements

R2 and R3 remain release gates for CLI conversation mode even for pull-only access. Local process ownership, OS account,
MCP connection/session, display name and repository cwd do not establish conversation
authority. A host integration must provide a qualified authority path for each call and
its project context; current lifecycle bootstrap requirements do not disappear when
activity delivery hooks are deferred.

If a CLI cell cannot supply this authority, its conversation-addressed tools fail closed
with an actionable unsupported explanation. The user explicitly authorized a second mode
for Windows Claude Desktop: one source per configured installation/profile, governed by
R12–R16. It authenticates that shared integration, not a conversation. Its release does not require
per-chat authority, which is explicitly outside this mode's contract. The opt-in disclosure
must include every chat/mode with access to the shared extension; Chat-only separation cannot
be promised when the host also exposes that extension in Code. This mode needs its own authorization and lifecycle contract in the implementation design
and never becomes an
automatic fallback or a way around CLI owner/generation/fork checks. An OS account alone
does not authorize an arbitrary local process to invoke the source.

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
mean that the selected conversation/shared source is registered or the hub is available. Status/setup must distinguish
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

Implementation and isolated prototypes are authorized now; unavailable native evidence
does not prevent development. Release/support claims remain gated per cell. Hosted native
CI may qualify OS primitives and synthetic lifecycle behavior, but it cannot stand in for
real vendor application interaction or a supported installation flow. No further user
approval of the already selected shared-source semantics is required by this PRD.

For M1, publish a checklist for every released cell identifying exact versions, test host,
artifact hashes, fixture/procedure and observed outcome for R1–R16, identifying which authority mode each requirement applies to. A cell is qualified
only when all applicable requirements pass; exclusions must remove the unsupported mode
from the advertised cell rather than waiving its declared identity or privacy requirements.
For shared-source cells, common state between opted-in chats is expected behavior; crossing
OS-user/profile/integration boundaries is still an isolation failure.

For M2 and M5, the acceptance corpus must include simultaneous chats, same-project chats,
resume, missing/conflicting/fork authority, process/PID replacement, offline operation,
lost replies, stale CAS, crash/restart and interrupted upgrade. Record expected admitted
operation IDs and compare retained state/results after recovery; never infer safety from
an empty log. Any isolation violation or lost admitted work blocks the affected release.

For M3, observe clean-profile onboarding in the actual vendor CLI or GUI for each installation route.
Record steps and failure recovery; the zero-developer-tools requirement applies to the
normal qualified route. No unsupported numeric time-to-install target is asserted before
these observations. Administrative enterprise deployment is a separate optional route.

For M4, repeat concurrent cold launch, daemon restart and mixed-client update tests with
versioned process/ownership evidence. Observe exactly one writer per scope and preserve
Windows/WSL separation during the same test window. Synthetic CI supplements, not replaces,
native application execution and cross-user access checks.

For M6, record A/B/A shared-source behavior and the labels returned by identity/status and
displayed in listings/dashboard. Verify opt-out, concurrent state changes, common receipt
advancement, restart and explicit revocation. No absence of per-chat metadata may be hidden
behind a conversation-looking label.

## Assumptions, exclusions and delivery

- Initial engineering targets are macOS ARM64 and Windows x64 for Claude CLI/Codex CLI,
  plus Windows x64 Claude Desktop shared-source mode. Exact minimum OS
  versions, test hardware and app builds remain open until a qualified support matrix exists.
- Intel Mac and Windows ARM64 are later candidate cells, not implied by the platform label.
- Existing hub credentials and network reachability are supplied through private setup;
  cloud gateway, per-host credential redesign and native hub deployment are excluded.
- Release passing cells independently; one unavailable application does not justify unsafe
  fallback or prevent release of unrelated qualified cells. Explicit shared-source mode is
  a selected cell with its own acceptance, not a waiver for a failed CLI identity cell.
- Official vendor catalog approval, native idle wake, tray UI, Windows/WSL unification and
  historical availability repairs are outside this milestone.
- Existing day-long delivery, physical subnet allow/deny and unattended hub reboot gates
  remain open unless independently executed; feature smoke tests do not satisfy them.
- Releases follow the maximum-one-per-America/New_York-day policy, accumulated at day's end.
  This PRD and its review do not by themselves establish a qualified release or successful
  live rollout; normal release and deployment checks still apply.

Detailed architecture must map R1–R16 to components, decisions, failure handling and tests.
The [implementation sequence](plan.md) must then be reconciled with that reviewed design.
