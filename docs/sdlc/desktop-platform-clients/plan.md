---
type: plan
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-04
tasks:
  - id: N01
    deps: []
  - id: N02
    deps: []
  - id: N02W
    deps: [N02]
  - id: N02M
    deps: [N02]
  - id: N03
    deps: [N01, N02]
  - id: N04
    deps: [N02, N03]
  - id: N05
    deps: [N03]
  - id: N06
    deps: [N01, N04, N05]
  - id: N07
    deps: [N01, N06]
  - id: N08
    deps: [N01, N06]
  - id: N08W
    deps: [N08, N02W]
  - id: N08M
    deps: [N08, N02M]
  - id: N09
    deps: [N01, N06]
  - id: N09W
    deps: [N09, N02W]
  - id: N09M
    deps: [N09, N02M]
  - id: N10
    deps: [N01]
  - id: N11
    deps: [N01, N03, N06]
  - id: N12
    deps: [N04, N10, N11]
  - id: N13
    deps: [N12]
  - id: N14
    deps: [N02W, N05, N10, N13]
  - id: N15
    deps: [N05, N08]
  - id: N15W
    deps: [N15, N08W]
  - id: N15M
    deps: [N15, N08M]
  - id: N16
    deps: [N05, N09]
  - id: N16W
    deps: [N16, N09W]
  - id: N16M
    deps: [N16, N09M]
  - id: N17
    deps: [N06, N07, N02W]
  - id: N18
    deps: [N06, N07, N02M]
  - id: N19
    deps: [N15W, N17]
  - id: N20
    deps: [N16W, N17]
  - id: N21
    deps: [N15M, N18]
  - id: N22
    deps: [N16M, N18]
  - id: N23
    deps: [N14, N17]
  - id: R01
    deps: [N19]
  - id: R02
    deps: [N20]
  - id: R03
    deps: [N21]
  - id: R04
    deps: [N22]
  - id: R05
    deps: [N23]
checkpoints:
  - "Reviewed DESIGN section 19, PROTOCOL and executable schemas precede changed admission, recovery or migration behavior."
  - "Native process, lease, private filesystem and peer-verified IPC primitives pass actual target-platform CI before production integration is qualified."
  - "Runtime activation and reconnect preserve one writer, immutable ownership, retained uncertain work and existing Linux behavior."
  - "Each CLI cell proves conversation authority; Windows Desktop deliberately proves one explicitly opted-in source shared by all exposed chats/modes."
  - "Each release task requires its own native installation and vendor evidence; another unqualified application/platform does not block an otherwise qualified cell."
  - "At most one production release per America/New_York calendar day; combine ready cells and announce actual deployment results."
deferred:
  - ChatGPT desktop, Codex desktop and macOS Claude Desktop
  - Intel Mac, Windows ARM64 and unqualified OS/application builds
  - Native hub installation or changes to existing hub network exposure
  - Per-chat privacy, attribution or targeted delivery inside the shared Desktop source
  - Native idle wake, unsolicited turns, optional activity hooks, notifications and tray applications
  - Cloud/remote MCP gateway, UI automation and private endpoint scraping
  - Windows/WSL daemon unification or shared mutable state
  - Startup-at-login, launchd socket activation and Windows system services
  - Automatic immutable-runtime garbage collection and automatic queue disposition
  - Closing historical availability, day-long delivery, subnet-deny or unattended hub-reboot gates without separate evidence
---

# Native CLI and shared Desktop implementation plan

## Approved basis and present state

This replaces the earlier discussion/probe-only sequence. The user authorized native
Windows x64 and macOS ARM64 Claude CLI/Codex CLI plus an explicitly shared Windows
Claude Desktop source on December 4. The [PRD](prd.md) at `15739d3` and amended
[technical design](tech-design.md) at `3cc7e23` passed their review gates; both loaded
with `ready: true` before this plan was drafted. No new approval of that selected scope
is required. Detailed native execution remains an acceptance gate, not permission to
start implementation. This plan passed the independent and external review gates; execution status remains separate.

The current production architecture and Linux behavior remain the baseline. Native
Windows and each WSL distribution have independent profile, daemon, IPC, runtime and
hub host identity. Within one profile multiple applications reuse one daemon. CLI
conversation authority remains separate from the explicitly shared Desktop grant.

An initial standalone process-witness/lifetime-lease package is already implemented on
`feat/native-client-foundation`, commit `bc425c7`, in its own worktree. Independent source
review and Linux focused QA passed; native Windows/macOS CI and production integration
were pending at this planning checkpoint. This is **partial N02** with N02W/N02M target gates still to be verified, not native client
support or completion of this plan. Recheck its exact head/results before integration.

Prior decisions used in sequencing:

- [Windows/WSL isolation](../../knowledge/windows-wsl-daemon-isolation.md): no local
  cross-environment discovery, fallback or shared database.
- [Protocol boundaries](../../knowledge/protocol-and-boundaries.md): daemon/hub-derived
  authority, exact owner fences, replay/CAS and receipt semantics must survive portability.
- [Vendor evidence gates](../../knowledge/vendor-evidence-gates.md): source portability,
  synthetic tests and historical Mac observations do not certify a new native cell.
- [Bounded reconnect](reconnect-contract.md) and [ADR006](adr-006-shared-desktop-source.md):
  implement the reviewed recovery and source-lifecycle contracts rather than infer them
  from a transport connection or model label.

Old T01–T10 references in historical notes describe the superseded discussion sequence.
The N/R identifiers below are the executable work order. They do not silently mark old
probes as passed.

## Execution rules

Each task is a reviewable, independently mergeable increment: unfinished routes remain
unadvertised and fail closed rather than becoming a partial production support promise.
A merge of a dormant primitive/schema is not a release. Before behavioral tasks, N01
must reconcile the relevant contracts; additive native foundations may be developed
independently while not used by the production daemon.

Use one isolated worktree per concurrently implemented task and integrate in dependency
order. Fix exact shared names/interfaces in an external exploration note before a
parallel batch. Do not share mutable `node_modules` or concurrently build the same `dist`.
After implementation, run the declared gates in order: `pnpm -r build`,
`pnpm -r typecheck`, `pnpm -r test`, then `pnpm release:check`. Native CI adds target
compiler/runtime and memory checks; Linux gates do not replace it. Independent review,
security review for authority/native input changes, external review and QA precede
advancing each completed increment. Preserve first failures and diagnostic limitations.

Common implementation nodes N02–N06/N08/N09/N15/N16 finish on reviewed source, shared
behavior tests and existing Linux regression evidence; they do not require both OS
execution lanes to finish. Target execution is an explicit graph node: suffix W means
Windows x64 and M means macOS ARM64. N17/N18 cover their own native core only. A missing
Mac runner or real Mac vendor result cannot hold R01/R02/R05, and a missing Windows
result cannot hold R03/R04. For a selected release cell, execute its ancestor subgraph;
other pending qualification nodes are not an implicit global barrier. A verified defect
in common code still blocks every affected cell until fixed and requalified.

No test duplicates a production host ID, rewrites a live queue, weakens durability or
changes hook/RPC timers. Signing infrastructure, standard-user test accounts and actual
vendor access are qualification dependencies; their absence leaves that cell pending,
not all implementation or all unrelated cells blocked. Do not bypass OS/vendor trust or
enterprise policy to get a passing result.

## Tasks and verifiable checkpoints

### N01 — Reconcile recovery, authority and compatibility contracts

Copy the approved native/profile/activation, bounded-reconnect and shared-source contracts
into DESIGN §19 before implementing changed behavior. Reconcile PROTOCOL and executable
schemas, including the exact HMAC challenge serialization, discriminated local owner,
public scope/kind, feature negotiation and static errors. Allocate runtime/daemon/hub
versions against the current baseline rather than blindly reuse the design's reserved
5/7/9 values. Existing vendor enums and ordinary CLI row/operation meanings stay intact.
Add schema/compatibility tests; unsupported new branches remain rejected until their
handlers exist. Record upgrade order and rollback prohibition.

**Done:** three contracts agree; old request/result corpus remains accepted where intended;
invalid mixed authority/scope combinations fail; new source admission cannot bypass an
unimplemented handler or missing hub feature. Reviewed contract changes are committed.

### N02 — Implement process witnesses and persistent lifetime leases

Integrate the reviewed standalone foundation as dormant native code. Preserve exact
process birth, alive/dead/unknown distinctions, held Windows process handles, safe receiver
and resource limits, OS-held nonblocking persistent lock identity and crash release.
Provide target-specific test fixtures and failure diagnostics; preserve the earlier root-path
and fixture findings. This common source task neither installs a daemon nor qualifies an OS.

**Done:** independent source/security review and Linux control tests pass, both target test
lanes are defined, resources are bounded by the contract and no lock deletion or PID-only
takeover is introduced. Actual Windows/macOS execution belongs to separate N02W/N02M nodes.

### N02W / N02M — Execute the foundation on one native target

N02W builds and tests Windows x64; N02M independently builds and tests macOS ARM64.
Use the respective compiler/runtime and supported native memory/sanitizer checks.

**Done per node:** that target's process/lease suite passes, including contention, crash,
access-denial, unsafe paths and resource limits; exact runner/compiler/runtime/source
versions and first failures are retained. N02W has no dependency on N02M or vice versa.
Neither alone establishes standard-user isolation or real vendor support.

### N03 — Verified profiles, private files and environment identity

Add native verified directory/file operations and the typed PlatformServices facade.
Validate complete parent chains, principal, file identity, ACL/mode, links/reparse points,
local storage and environment exclusions. Initialize profile descriptor and stable random
hub host ID under the bootstrap lease with create-if-absent winner reuse. Preserve existing
POSIX defaults; reject Windows WSL UNC/WSL shared Windows state. Implement bounded private
read and atomic revision/CAS replacement for runtime, grant and recovery records.

**Done:** source review and shared/control fixtures demonstrate one profile/host ID under
concurrent initialization, revision failure containment and unchanged unrelated state.
Native wrong-principal, link/reparse, parent-change, filesystem and write/flush cases are
implemented as target fixtures, executed independently in N17/N18 before that OS is qualified. Known host preflight collision and unavailable
first-setup hub remain explicit; random uniqueness is not advertised as a reservation.

### N04 — Bounded native private IPC and peer evidence

Implement Windows named pipes and macOS Unix sockets through the native owner of the
handles. Verify OS peer principal/PID and exact process birth without private Node internals.
Windows uses protected DACL, remote denial, exclusive first instance and multiple subsequent
instances; client rights cannot create server instances. Add bounded read/write/backpressure,
completion cancellation and connection epochs; retain the existing Linux adapter.

**Done:** source review and shared framing/cancellation/control tests pass; target fixtures
cover two concurrent peers, wrong principal/PID/profile, endpoint collision, remote pipe
denial, malformed/oversized input, 256-connection and 64-pending-operation boundaries,
shutdown and late completions. Native execution is an independent N17/N18 gate, not a
both-platform completion condition on this common code task. Unknown post-dispatch
outcomes remain uncertain; socket closure never becomes a receipt.

### N05 — Verified runtime provisioning and native launch

Extend the existing immutable runtime bootstrap with platform manifests, bundled pinned
Node/addon/payload, exact publisher or pinned-manifest trust and private staging. Expose
selected-runtime/revision records without activating existing installations. Add fixed
native child launch, argument/environment/handle restrictions, Windows job-policy handling
and bounded provisioning/cancellation. No downloads or compilation in hooks/reconnect.

**Done:** corrupt/wrong-architecture/untrusted publisher artifacts fail without changing
selection; concurrent staging converges; plugin-cache removal does not remove the staged
runtime in shared/control fixtures. Native quoting/Unicode launch and allowed/denied
Windows job-breakaway fixtures are supplied for N17; macOS launch fixtures execute in N18. A blocked kernel
operation is reported uncertain, not claimed cancelled. Consumer artifacts need no compiler,
Git or global Node.

### N06 — Singleton lifecycle, activation journal and legacy migration

Wire verified profiles/IPC/leases/runtime into daemon startup and management. Implement
first setup, ordinary verified lazy restart and explicit upgrade as separate paths.
Acquire activation then lifetime ownership/exclusive endpoint before state; hold lifetime
through database close. The target uses raw non-migrating inspection and checked VACUUM INTO
backup before migration; it remains diagnostic-only until the coordinator CAS verifies the
exact epoch/digest. Preserve pending and blocked work. Add explicit reconciliation and
safe wrapper uninstall. Inventory and persistently quiesce legacy producers/contenders
before migration; incomparably formatted Mac births are retained, not guessed equivalent.

**Done:** the isolated common state-machine/process matrix covers every journal boundary,
unavailable owner evidence, paused legacy stale-path contender and pre-schema target crash.
Exactly one state writer and no early admission are observed in that control. Native
filesystem/process behavior and reboot persistence of producer disablement are separately
required by N17/N18 for each platform, not both for completing this common implementation. Ordinary
connect/hello retains the 5,000 ms budget and one spawn; errors do not replace a newer daemon
or cause Windows/WSL fallback. Old blocked work does not have to disappear for shutdown.

### N07 — Persistent bounded hub reconnect

Implement the [reviewed reconnect state machine](reconnect-contract.md) through the verified
profile/runtime path. Persist attempt reservations and recovery CAS/request UUIDs before
socket creation; qualify all prescribed delay, jitter, half-open, stability-credit and
current-socket fences. Known replacement suspends for local recovery; a generic exhausted
outage retains slow automatic recovery. Fixed diagnostics separate transport from storage
and never claim an unknown closure proves a competing daemon.

**Done:** the full deterministic matrix and real isolated-socket termination race pass,
including crash/restart debt, missing/corrupt records, clock changes, late callbacks and
operator replay. No unreserved attempt, automatic host rename, new mutation/replay identity
or timeout relaxation occurs. Existing Linux regression/availability trade-offs are recorded.

### N08 — Native Claude CLI conversation adapter

Adapt owner discovery, current hook generation, exact native process birth and project
context to native services. Qualify the CLI's own MCP/hook route, independently of the
Desktop extension. Preserve retirement, supersession and retained-operation fences;
spawn-time environment ID remains only a potentially stale hint. Keep activity delivery
out of the first milestone while retaining necessary authority lifecycle hooks.

**Done:** common adapter review and Linux/control tests preserve same-cwd separation,
resume/clear, stale environment, reused PID, unknown owner, end tombstones, project and
post-await fences. Missing authority never falls back to shared mode. Target fixtures are
provided but completion of both native executions is not required for this source node.

### N08W / N08M — Claude authority fixtures on one native target

N08W executes the N08 process/lifecycle corpus on Windows x64; N08M executes it on macOS
ARM64. Each depends only on its own foundation execution lane and common implementation.

**Done per node:** exact target evidence covers the N08 cases and unchanged hook budgets.
Missing or conflicting authority fails closed. Actual vendor evidence remains N19/N21;
a pending other-platform fixture run does not block this node.

### N09 — Native Codex CLI conversation adapter

Use per-call matching root metadata, trusted context bootstrap and a pinned client per root
through native process/IPC services. Retain the 128-root pool, bounded operation lookups,
fork rejection and no environment/cwd identity substitution. Make absent/ambiguous
registration diagnostics accurate for the native launch route.

**Done:** common adapter review and Linux/control fixtures prove simultaneous roots,
reconnect/resume, forks, metadata/process/project fences and non-adoption of another root's
retained operations. Both native fixture definitions exist; their results gate separate nodes.

### N09W / N09M — Codex authority fixtures on one native target

N09W executes the N09 corpus on Windows x64; N09M executes it on macOS ARM64.

**Done per node:** that target passes matching root metadata, fork rejection, owner/process
replacement, bounded pool/lookup and retained-operation tests. Actual vendor evidence
remains N20/N22. Neither native fixture node depends on the other.

### N10 — Hub shared-source scope and legacy interoperability

Implement immutable session/shared-source scope, source kind and the negotiated
`shared-desktop-source-v1` feature in the existing hub. Shared rows serialize as vendor
`other` only through the dedicated source registration path. Enforce the `shared-` prefix
through allocation/rename and reject scope/kind changes or generic adoption during
registration/reincarnation. Preserve ordinary legacy sessions and schemas through migration.

**Done:** actual old-version list parsers consume new hub results; public scope is truthful,
invalid combinations/adoptions fail and old clients still list/address the shared handle.
Missing feature keeps shared admission pending. Schema backup/migration and replay behavior
pass; no hub exposure or deployment topology changes.

### N11 — Shared catalog and local lifecycle management

Create the durable bounded catalog with prepared/enabled/revoked/retired states, immutable
profile/project/source IDs, key epochs, revision/CAS and replayable lifecycle requests.
Implement prepare → private credential publication → exact-revision enable with disabled
crash recovery. Local inspect/preview/revoke/re-enable/retire/project-replacement flows
preserve old identities and queued work; they are not MCP model tools.

**Done:** 128-row/4-KiB bounds, duplicate setup, credential-publication crashes, stale CAS,
lost replies and wrong-profile files are covered. At most one non-retired source per
profile. Project change creates a new UUID; retired sources cannot be reused. Revoke warns
that admitted work can finish and never performs implicit queue disposition.

### N12 — Dedicated shared grant authentication and IPC pinning

Add the new shared-source hello/challenge branch using N01 schemas and native peer evidence.
Bind the one-shot HMAC proof to connection/boot/source/profile/epoch/PID/birth with the
specified expiry, constant-time comparison and strict serialization. Recheck catalog
revision, enabled state and peer life before pinning, every operation and after awaits.
Require negotiated hub support; reject CLI/hook assertions and prevent any CLI fallback.

**Done:** positive explicit grant and all wrong-source/profile/key/epoch/peer, replay,
expiry, revoke-race and malformed cases pass. No grant material appears in MCP arguments,
results or diagnostics. One invalid connection does not affect others. Same-account
file-reading attacks remain honestly outside the stated OS-account boundary.

### N13 — Shared operations, receipts and retained source recovery

Wire source-owned methods and retained operation ownership to the pinned shared binding.
Restore the durable source after wrapper/daemon restart and handle lost registration replies
without duplicate source creation. Same-source authorized reconnects can inspect common
retained outcomes; revoked/retired/other-profile or CLI clients cannot adopt them. Preserve
per-operation UUIDs, replay keys and board CAS. Force capability none/wake off.

**Done:** simultaneous A/B/A synthetic calls show common role/topics/inbox/read state and
independent operation IDs. Revoke/admission linearization, already-admitted drain, late
callbacks, re-enable, reincarnation and project retirement pass. Gone topic memberships
continue capturing deliveries; backlog after re-enable and retired accumulation are
explicitly tested/disclosed. No per-chat receipt, wake or resend claim is introduced.

### N14 — Shared Desktop setup, visibility and Windows package

Build the qualified binary MCPB route over the immutable runtime. Private setup requires
explicit sharing consent and explicit project, explains all chats/modes with extension
access, and publishes the protected integration grant. Render immutable shared scope in
whoami/status/listings/dashboard independently of editable role/name. Include local
revocation/project-change UX, actual version/readiness diagnostics and recovery instructions.

**Done:** package smoke and setup tests prove no grant/no registration before opt-in,
private-origin protection, credential redaction, correct common-state labels and static
policy/trust failures. No hooks or native wake are installed for shared mode. Package
verification/signing, clean GUI install and actual two-chat evidence remain N23.

### N15 — Claude CLI distribution and onboarding

Add native platform artifacts and supported Claude CLI installation route, with pinned
runtime/addon, required authority hooks, private setup, actual bound-identity diagnostics,
explicit activation and wrapper-only uninstall. Match hook command/shell/structured arguments
to each qualified platform; no Git Bash dependency is assumed. Activity hooks remain deferred.

**Done:** common packaging/setup code, manifests, test definitions and consumer instructions
pass review and Linux/control checks. Instructions distinguish Claude CLI from Desktop
shared extension and never imply one CLI conversation can choose the source grant.
No both-architecture artifact execution is a prerequisite for this common source node.

### N15W / N15M — Build and smoke the Claude package for one target

N15W builds Windows x64 artifacts after N08W; N15M builds macOS ARM64 artifacts after N08M.

**Done per node:** the selected target package passes spaces/Unicode, manifest integrity,
clean PATH without global Node/Git, private setup, staged update, mixed-contract rejection
and wrapper-only uninstall smoke. It uses only its qualified native binaries. Actual
installation in the vendor remains N19/N21; the other target's artifacts may remain pending.

### N16 — Codex CLI distribution and onboarding

Add native platform artifacts and the supported local Codex CLI plugin/MCP installation
route, private setup, metadata-preserving wrapper, actual root-binding diagnostics, explicit
activation and wrapper-only uninstall. Preserve host-controlled hook/plugin trust.

**Done:** common packaging/setup code, manifests, test definitions and instructions pass
review and Linux/control checks. The defined route does not require manual JSON/TOML or
global runtime; actual native smoke is split into N16W/N16M.

### N16W / N16M — Build and smoke the Codex package for one target

N16W builds Windows x64 artifacts after N09W; N16M builds macOS ARM64 artifacts after N09M.

**Done per node:** that target passes clean PATH, spaces/Unicode, integrity, private setup,
missing/conflicting metadata, mixed versions, staged update, uninstall and independence
from removable plugin cache. Actual vendor installations remain N20/N22. The other OS's
package is not a dependency.

### N17 — Windows core and independent WSL qualification

Execute the native Windows x64 integrated core with ordinary unprivileged accounts,
including a second account for denial. Execute all native fixtures supplied by N03–N06:
private file/CAS and process races, IPC/ACL/reparse boundaries,
singleton/lifecycle and signed runtime activation with retained operations. Run Windows
plus one WSL distribution and two separate WSL distributions concurrently using distinct
persisted host IDs; restart/update each independently. Exercise reasoned and reasonless
synthetic host conflicts and recovery without changing production identities.

**Done:** exact Windows/runtime/artifact versions, standard-user access, job-lifetime
behavior, independent state/IPC/host IDs, cross-user denial, crash/upgrade and reconnect
results are retained. Hosted administrator CI alone is not this gate. This core checkpoint
is reusable by each Windows cell; it does not require all three vendor cells to pass first.

### N18 — macOS core qualification

Execute native macOS ARM64 integrated lifecycle/private IPC/process/filesystem services
under ordinary users, executing the N03–N06 native fixtures with second-user denial, private
file/CAS/link/peer/process cases, signed/notarized binaries and normal
quarantine handling. Exercise crash/activation and legacy Mac whole-second-birth migration
or explicitly exclude that migration route from the released installation cell. Verify
shared daemon survival beyond one client's exit and no competing state writer. Close the
originating supported terminal/GUI host while a second client remains active; record the
host/build and process evidence, verify daemon ownership and successful operations from
the surviving client. A CLI exit alone does not qualify GUI descendant-cleanup behavior.

**Done:** exact macOS/runtime/artifact versions, permissions, process/lifetime, sanitizer,
backup/migration and bounded-reconnect evidence pass. No quarantine bypass is needed.
Windows hardware/WSL acceptance is not a dependency of this platform checkpoint.

### N19 — Windows Claude CLI actual vendor acceptance

Using N15W and N17, test a clean supported installation and two real same-cwd Claude CLI
conversations. Complete direct/topic send/read, memberships and board CAS; exercise
resume/clear, one-client exit, restart, offline retained lookup and mixed-version recovery.
Verify both this CLI identity and an independently installed WSL client remain distinct.

**Done:** all applicable PRD R1–R11 cases have versioned observed evidence; unsupported
workspace modes are excluded explicitly. Missing authority/policy failures are actionable.
Actual normal usage does not need Git/global Node/manual config. Shared Desktop is not a
prerequisite and its grant cannot be selected by this CLI binding.

### N20 — Windows Codex CLI actual vendor acceptance

Using N16W and N17, test clean installation, two real roots, per-call metadata, fork denial,
same-project separation, resume/restart and direct/topic/board exchange. Include common
daemon use with another native client instance in this tested cell and independent WSL operation.

**Done:** applicable R1–R11 cases pass with exact version evidence, including retained
unknown outcomes and policy failures. Another root's unread/private history is not exposed.
Claude Desktop qualification is not a prerequisite.

### N21 — macOS Claude CLI actual vendor acceptance

Using N15M and N18, execute the equivalent real two-conversation Claude cases on the exact
macOS ARM64 installation route, including resume/clear and daemon survival after client exit.

**Done:** applicable R1–R11 cases pass, with explicit platform applicability for Windows/WSL
R7 rather than claiming it was tested on Mac. Historical Mac evidence is not reused as proof
for this build. The Mac cell can advance independently of unqualified Windows cells.

### N22 — macOS Codex CLI actual vendor acceptance

Using N16M and N18, execute the equivalent real two-root Codex cases on macOS ARM64, with
metadata/fork/project evidence, restart and shared daemon survival after client exit.

**Done:** applicable R1–R11 cases pass with exact versions; no desktop UI/native-wake claim
is inferred from CLI success. The cell is independently releasable once its gates pass.

### N23 — Windows shared Claude Desktop actual vendor acceptance

Using N14 and N17, install the signed package through the supported GUI in a clean user
profile. Observe explicit sharing opt-in/project selection and real Chat A/B/A operations;
include Code if the host exposes the same extension there. Check common unread state,
name/role/topics, direct/topic exchange and board CAS. Test two wrappers, app close/reopen,
daemon restart, revoke/re-enable, project replacement, stale credential and retained unknown
outcome lookup. Verify coexistence with independently identified CLI and WSL clients.

**Done:** applicable R1–R16 cases pass with shared-scope expected outcomes. No per-chat
identity is required or claimed. Cross-profile/user/CLI adoption fails. Actual GUI policy,
trust, origin and uninstall behavior are recorded; granted access remains explicit.

### R01–R05 — Qualify and publish only completed support cells

These are five independent release-eligibility tasks, not five requested releases:
R01 Windows Claude CLI (N19), R02 Windows Codex CLI (N20), R03 macOS Claude CLI (N21),
R04 macOS Codex CLI (N22), R05 Windows shared Claude Desktop (N23). Each task applies the
same checklist below to its own prerequisite evidence; no edge to an unrelated unqualified
application is implied. Combine eligible cells into at most one production release per
America/New_York day, normally at end of day. An ineligible cell remains unadvertised.

**Done for the selected cell:** independent final review/QA and exact-head CI pass; ordered
Linux/workspace packaging gates remain green; actual platform/vendor evidence and signing
checks match published artifact hashes; support matrix, installation/update/recovery/
uninstall instructions, operations guide, roadmap and evidence describe that cell's real
boundaries. Publish immutable assets before catalogs reference them. Follow LOCAL_RELEASE_DEPLOY
for announced maintenance, timer/updater coordination, pinned cutover and database/backups/
checkpoint/connection verification; restore the timer. R05 additionally requires the
feature-capable existing hub to be deployed and verified before shared admission is enabled.
No rollback after new-schema admission. Announce actual results to the user and
`kommutator-feedback`, update handoff with fresh CAS, and distinguish local rollout from
remote client upgrades. Do not publish a second same-day release to add another ready cell.

## Per-cell dependency check

| Release eligibility | Required platform execution ancestors | No dependency on |
| --- | --- | --- |
| R01 Windows Claude CLI | N02W, N08W, N15W, N17, N19 | N02M/N08M/N09M/N15M/N16M/N18/N21/N22 |
| R02 Windows Codex CLI | N02W, N09W, N16W, N17, N20 | N02M/N08M/N09M/N15M/N16M/N18/N21/N22 |
| R03 macOS Claude CLI | N02M, N08M, N15M, N18, N21 | N02W/N08W/N09W/N15W/N16W/N17/N19/N20/N23 |
| R04 macOS Codex CLI | N02M, N09M, N16M, N18, N22 | N02W/N08W/N09W/N15W/N16W/N17/N19/N20/N23 |
| R05 Windows shared Desktop | N02W, N17, N23 and Windows-only N14 smoke | All M-suffixed nodes, N18/N21/N22 and CLI qualification nodes |

The reviewed common implementation/hub/schema dependencies remain in every applicable
ancestor closure. The table removes unrelated platform execution gates, not security or
regression review of shared code. N17/N18 must qualify the exact selected release head;
changes after an earlier core run require affected cases to be rerun before release.

## Coverage and next checkpoint

| Design component / requirement | Implementation | Qualification |
| --- | --- | --- |
| PlatformServices and ProfileResolver; R6–R8 | N02–N04 | N02W + N17 or N02M + N18 |
| RuntimeProvisioner, ActivationCoordinator, legacy migration; R4–R6/R9 | N05/N06 | N17/N18 plus selected vendor cell |
| Host identity and bounded reconnect; R7/R9/R10 | N03/N07 | N17/N18 |
| ConversationAuthorityAdapter and pinned pool; R1–R3/R10 | N08/N09 | N08W/N09W → N19/N20; N08M/N09M → N21/N22 |
| Shared catalog, grant and operation owner; R12/R14–R16 | N11–N13 | N23 |
| Hub feature/public scope and legacy clients; R13 | N01/N10 | N10 tests and N23 |
| PrivateSetup, distribution and diagnostics; R4/R5/R11–R13 | N14–N16 | N15W/N16W → N19/N20; N15M/N16M → N21/N22; N14 → N23 |
| Cross-contract consistency and support disclosure; all applicable requirements | N01, R01–R05 | Exact-head CI plus selected cell evidence |

The immediate implementation checkpoint is N01 in parallel with finishing N02 common
source review, while N02W/N02M execute independently. After N01/N02, N03 private
profile/filesystem work can proceed without waiting for both target qualification lanes. N04 and N05 can proceed independently after
N03 using fixed facade names. The graph intentionally permits common hub scope work N10
alongside native foundations after N01. It does not put packaging or vendor acceptance
before the authority it must exercise.

No task closes historical #9/#19/#22/#25 merely by passing a native test. Day-long message
delivery, physical subnet deny, unattended hub reboot and native idle wake remain separately
tracked. Diagnostic-only probes remain useful evidence, not substitute registrations.
