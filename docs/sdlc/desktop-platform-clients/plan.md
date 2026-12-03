---
type: plan
feature: desktop-platform-clients
status: draft
review_decision: proceed
tasks:
  - id: T01
    deps: []
  - id: T02
    deps: [T01]
  - id: T03
    deps: [T02]
  - id: T04
    deps: [T03]
  - id: T05
    deps: [T04]
  - id: T06
    deps: [T04]
  - id: T07
    deps: [T04]
  - id: T08
    deps: [T05, T07]
  - id: T09
    deps: [T06, T07]
  - id: T10
    deps: [T08, T09]
checkpoints:
  - "Discussion gate records user-approved probe scope before live execution."
  - "Each proposed app/mode/OS/architecture cell has versioned transport and chat-authority evidence or an explicit no-go."
  - "Reviewed requirements and technical design precede implementation authorization."
  - "Each supported cell passes native GUI, privacy, recovery, packaging and upgrade qualification before release."
  - "Unsupported cells and historical acceptance gates remain explicitly open or excluded."
deferred:
  - Native idle wake and app-server access to an existing desktop UI thread
  - Optional activity hooks and human notification or tray applications
  - Cloud or remote MCP gateway and broader network exposure
  - Native Windows or macOS hub installation
  - Installation-level mailbox fallback without a new product decision and design
  - Additional CPU architectures until separately selected and qualified
  - Official vendor catalog approval and unrelated reliability or retention work
---

# Desktop client work sequence — discussion draft

## Basis and boundaries

This plan initially sequenced the user's request under the missing-design allowance.
The user subsequently authorized detailed requirements and architecture work.
[Product requirements](prd.md) now define the acceptance contract; the feature technical
[design](tech-design.md) and ADRs specify the proposed mechanisms. Their review readiness is not native
qualification or implementation authorization. No live probe, installation, runtime
change or service change is authorized merely by writing or reviewing these documents.

T03 architectural drafting can proceed now as explicitly requested. Its completion gate
still follows T02: actual app-authority evidence must resolve each proposed support cell
before freezing its adapter contract. T01/T02 native probes and T04 implementation scope
remain unexecuted; neither the task graph nor completed drafts claim otherwise.

Windows and WSL must support simultaneous independent operation: one daemon per
user/profile in each environment, separate IPC/runtime/state, and independent hub
connections. Cross-environment daemon discovery/reuse or shared mutable databases are
excluded. Session identity must not collapse because the physical host is shared.
See [the recorded decision](../../knowledge/windows-wsl-daemon-isolation.md).

The target is native macOS and Windows **clients of the existing hub**, for Claude
Desktop, ChatGPT desktop and Codex desktop. The first milestone exposes user-requested
send/read/topics/boards. Product names alone do not distinguish local from hosted modes.
macOS ARM64 followed by Windows x64 is a discussion proposal, not an approved platform
floor or a mandatory sequence; OS versions, architectures and available test machines
must be agreed. No schedule or effort estimate is asserted.

Relevant prior decisions: [architecture](../../ARCHITECTURE.md) establishes shared daemon
and hub authority; [roadmap](../../ROADMAP.md) separates qualified platforms from open
acceptance; [vendor evidence](../../knowledge/vendor-evidence-gates.md) limits historical
Claude Code claims; [Codex root identity](../../knowledge/codex-root-identity.md) requires
per-call identity and does not certify desktop GUI threads. [DESIGN §§3, 9, 12, 13, 19](../../DESIGN.md),
[PROTOCOL caller identity](../../PROTOCOL.md#caller-identity) and
[MVP acceptance](../../MVP_PLAN.md) remain authoritative. No current support statement is
changed by this draft.

## Tasks and verifiable checkpoints

Next-stage authorization and actual inventory/installer evidence are recorded in
[native feasibility](native-feasibility.md). The user selected this Windows host and
Claude Desktop preparation, then reported installation and sign-in. This advances T01;
it does not complete T02 or authorize a production daemon cutover. Application authority
and native lifecycle qualification remain separate from inventory and synthetic probes.

### T01 — Agree scope and authorize bounded feasibility probes

Discuss target app builds/modes, OS/CPU coverage, independent chat mailboxes and the
proposed rollout order. Prepare a disposable probe procedure with synthetic data,
private credentials, cleanup and explicit trust prompts. Record the user's decisions
and permission for the specific live probes before executing them. Existing operational
authorization does not substitute for this feature's discussion gate.

**Done:** a scope/decision record identifies approved and undecided cells, test machines,
probe boundaries and user approval. If approval is absent, later work remains pending.

### T02 — Establish versioned transport and identity feasibility

For each selected Claude Desktop, ChatGPT desktop and Codex desktop cell, record exact
app/build, mode, OS/build, architecture, MCP revision, transport and extension/plugin
manifest version. Identify supported MCP versions explicitly, including initialization
or discovery differences; do not treat an MCP transport session as conversation identity.
Probe native execution, not WSL as a Windows substitute. Capture sanitized evidence in
`spikes/RESULTS.md` with linked fixtures/results.

Exercise two simultaneous chats in the same project/cwd, shared MCP process, chat
switching/resume, app restart, missing/conflicting metadata and fork/subagent calls.
Determine which host-provided per-call authority can bind the correct chat and trusted
project context, including workspace-less chats and extension-cache cwd. Current plugin
registration/context bootstrap may require lifecycle hooks even when activity delivery
hooks are deferred; qualify those hooks or a newly reviewed equivalent before claiming
pull feasibility. Process
ownership, cwd, environment IDs, display names and model-supplied arguments are not
substitutes. Test runtime availability and `node:sqlite`; a bundled host Node is not
automatically Node 26.13.0.

**Done:** every selected cell has an evidence-linked go/no-go/unknown result for local
transport, supported MCP revision and secure chat binding. Unknown means not qualified;
unsupported authority fails closed for session-addressed tools. No real inbox is read
or acknowledged. An app-level mailbox fallback requires a new user decision and design.

### T03 — Specify requirements and native platform security/lifecycle design

Use the feature PRD, technical design and ADRs drafted under the user's architecture
authorization. Finalize them for T02-proven cells, retaining explicit no-go/unknown
contracts for unqualified cells. Define
session/project selection for chats without a repository cwd, membership, lifecycle,
retirement and recovery without weakening existing author or project authority.
Design one shared daemon per OS user and a single authoritative runtime installation;
app extensions are thin entry points, not independent daemon copies.

Design explicit Windows/WSL environment separation: native launchers must not invoke
WSL as a fallback or manage its daemon, and WSL launchers must not manage the Windows
daemon. Keep configuration, mutable state and singleton namespaces independent.

For Windows choose and justify private IPC (the named-pipe placeholder is a candidate,
not existing support; no automatic open-localhost-TCP fallback). Specify process
creation identity/PID reuse, IPC authorization and singleton ownership, user SID/ACL
protection, reparse-point checks, private file atomic
replacement, locked-file/crash behavior and native launch/cleanup. For macOS specify
process-birth evidence, private Unix IPC/files, GUI launch environment, runtime placement,
signing/notarization and per-user startup or lazy activation. Design shared runtime
version negotiation, updates, compatibility-constrained recovery, uninstall and multi-app
coexistence. Never downgrade a state schema or restore an older database after new work
has been admitted; prefer fix-forward recovery and retain backups. Require
equivalent ownership/privacy guarantees without weakening existing Unix checks. Resolve the
packaging/runtime choice; do not silently rely on a vendor's unpinned Node.

Prefer extension/plugin-led provisioning of the reviewed shared runtime; a standalone
client installer is a fallback design choice, not a mandatory second installation.
Define no-Git/no-global-Node onboarding, private hub/key setup, supported host UI
installation, plugin/extension trust, managed-device policy failures and safe diagnostics.
Review and qualify the [bounded reconnect contract](reconnect-contract.md) linked from
tech-design section 3 before concurrent native cells can qualify. It proposes thresholds,
recovery UX and availability trade-offs; an observed close reason is not a complete
collision detector. Implementation and native execution of this policy remain pending.

Record any new recovery contract in DESIGN §19 before its implementation, and reconcile
PROTOCOL and executable schemas if affected. Preserve `removeNodeProtocol: false`.

**Done:** requirements and reviewed design cover each feasible cell, unresolved decisions,
platform threat boundaries, user journey and testable acceptance. Unsupported cells have
explicit exclusions. This task produces design artifacts, not implementation decisions
disguised as an approved plan.

### T04 — Approve implementation scope and revise this sequence

Review feasibility and design with the user, including platform order and conditional
release boundaries. Update task dependencies when the approved design introduces work
not represented here. Separate technical review readiness from user authorization. If an earlier user decision
already authorizes the concrete conditional scope, record that authority without asking
again; seek a new decision only for unresolved or materially changed scope.

**Done:** recorded approval authorizes the concrete implementation scope and reviewed
requirements/design; this plan validates with a complete dependency graph. Without this
gate, T05 onward must not execute.

### T05 — Implement and package the selected macOS client foundation

Implement the approved native platform primitives, runtime launcher and shared per-user
installation lifecycle. Package selected architectures with the pinned runtime, private
configuration, verification, signing/notarization as designed, upgrade and uninstall.
Keep existing Linux behavior and protocol authority intact.

**Done:** native macOS process/IPC/privacy/launch and package tests pass on selected
versions/architectures; two app launchers share one daemon and closing one leaves the
other usable. Installation and recovery artifacts are reviewable before release.

### T06 — Implement and package the selected Windows client foundation

Implement the reviewed native Windows identity, IPC, ACL/private-file and process-launch
contracts. Package the selected runtime/architectures with per-user setup and lifecycle
management. A pipe-shaped path or WSL pass alone cannot satisfy this task.

**Done:** real Windows tests verify PID reuse, cross-user access denial, singleton races,
reparse-point rejection, locked-file/crash recovery, paths with spaces/non-ASCII, GUI
launch and uninstall. Multiple apps within Windows share one daemon without competing runtime updates;
Windows installation and launch leave WSL runtime, state and daemon untouched.

### T07 — Implement qualified local application adapters and onboarding

Implement only T02/T04-qualified application/mode contracts, supported MCP revisions
and host-native installation wrappers. Bind calls through `ipc.hello`; daemon and hub
retain identity, authorship and membership authority. Keep vendor delivery code in
`packages/agentd/src/adapters/`. Expose pull send/read/topics/boards with honest capability
reporting and helpful unsupported-mode/managed-policy errors. Preserve explicit host
trust; no global inbound acceptance or private endpoint discovery.

**Done:** behavioral fixtures verify chat separation, missing/conflicting/fork rejection,
MCP compatibility, topic/board authorization, board CAS and private setup without Git,
global Node or normal manual JSON editing. Platform-independent artifacts can complete
here; native package integration is qualified in T08/T09.

### T08 — Qualify and release eligible macOS application cells

Integrate T05/T07 on actual macOS hardware and the intended GUI apps. Demonstrate two
chats and a cross-host exchange through the existing hub, send/read, topic membership
and board CAS. Exercise app/daemon restart, owner/PID replacement, offline queue/replay,
lost replies/unknown outcomes and receipts. An unknown send is not failure proof; socket
write/close is not read proof. Validate clean installation, trust denial, managed policy,
upgrade/compatible recovery, uninstall and coexistence across app versions.

**Done:** each released cell has versioned native GUI evidence, package integrity and
regression results, and published version-matched support scope, installation/update
instructions, limitations and evidence links. Release only passing cells under the approved scope; failed or
unavailable cells stay unsupported. macOS does not depend on Windows qualification.

### T09 — Qualify and release eligible Windows application cells

Run the T08 scenarios on real native Windows with T06/T07, including GUI launcher
behavior, selected user-session startup/logon and cross-user isolation. Record native
execution separately from WSL. Verify upgrade/restart cannot reuse another chat's
identity or lose durable pending work. Run Windows and WSL clients simultaneously
against the same hub: both exchange messages under distinct session identities. Restart
and update each environment independently while the other continues operating; verify
no shared mutable database, cross-environment singleton collision or shutdown. Repeat
with two WSL distributions and verify independent identities, state and lifecycle.

**Done:** each released Windows cell has independent versioned GUI, privacy, packaging
and recovery evidence, and published version-matched support scope, installation/update
instructions, limitations and evidence links. Release passing cells without waiting for unrelated app cells;
unavailable/failed cells remain unsupported. No macOS or Linux result substitutes.

### T10 — Reconcile support matrix and remaining work

After platform qualification dispositions, reconcile the combined matrix against the
version-matched documentation already published by T08/T09. A platform task
may conclude with a documented no-release disposition; T10 does not retroactively gate
an independently approved release in T08/T09. Expand architectures or modes only through
their own qualification and approval.

**Done:** support documentation matches observed results and preserves open day-long,
physical allowed/denied-subnet and existing hub reboot gates. Any future native-wake or
gateway work has a separate proposal; no pending cell is described as supported.

## Validation and release discipline

For subsequent implementation use Node 26.13.0, pnpm 12.18.0 and
`pnpm install --frozen-lockfile`; run `pnpm -r build`, `pnpm -r typecheck`, then
`pnpm -r test`, and `pnpm release:check` for packaging. Add meaningful native behavior
tests and CI jobs; synthetic tests complement actual GUI acceptance. Platform releases
share the maximum-one-release-per-America/New_York-day policy, accumulated at end of day;
coordinate qualifying cells into a daily release rather than releasing each cell separately. Preserve replay
keys, transactional sequences, board CAS, receipt rules, hook fail-open behavior and
unchanged 140/90 ms timers. Keep credentials outside source and logs. The current
documentation task runs handoff/graph validation only, not implementation tests.

## Deferred scope

Native idle wake, optional hooks, human notifications and tray UI are later capabilities.
Cloud/remote MCP needs a separate gateway and authorization design; the private hub WS
endpoint is not a public MCP endpoint. Native hub ports, internet exposure and broader
LAN access are excluded. Installation-level shared mailboxes need explicit product
approval and new identity semantics. Intel Mac/Windows ARM64 remain candidate targets
until selected; official catalogs and unrelated reliability/retention work are separate.
No prototype or short smoke test closes existing day-long, subnet or reboot acceptance.
