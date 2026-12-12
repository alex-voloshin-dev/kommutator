---
type: plan
feature: native-runtime-launch
status: draft
review_decision: proceed
date: 2026-12-06
tasks:
  - id: P01
    deps: []
  - id: F01W
    deps: [P01]
  - id: F01M
    deps: [P01]
  - id: P02
    deps: [P01]
  - id: P03
    deps: [P02]
  - id: P04
    deps: [P03]
  - id: P05
    deps: [P01, P02]
  - id: P06
    deps: [P04, P05]
  - id: P07
    deps: [P06]
  - id: P08
    deps: [P04, P06]
  - id: P09
    deps: [P07, P08]
  - id: P10W
    deps: [F01W, P09]
  - id: P10M
    deps: [F01M, P09]
  - id: P11
    deps: [P02]
  - id: P12
    deps: [P09, P11]
  - id: P13
    deps: [P12]
  - id: P14W
    deps: [P10W, P12, P13]
  - id: P14M
    deps: [P10M, P12, P13]
  - id: P15A
    deps: [P08]
  - id: P15
    deps: [P12, P15A]
  - id: P16
    deps: [P12, P15A]
  - id: P17
    deps: [P02]
  - id: H01
    deps: [P17]
  - id: P18
    deps: [P12, P17]
  - id: P19
    deps: [P18]
  - id: P20
    deps: [P19, P15A]
  - id: P21
    deps: [P14W, P20]
  - id: P22W
    deps: [P10W, P15]
  - id: P22M
    deps: [P10M, P15]
  - id: P23W
    deps: [P10W, P16]
  - id: P23M
    deps: [P10M, P16]
  - id: P24W
    deps: [P14W, P22W]
  - id: P25W
    deps: [P14W, P23W]
  - id: P24M
    deps: [P14M, P22M]
  - id: P25M
    deps: [P14M, P23M]
  - id: P26W
    deps: [P14W, P21, H01]
  - id: E01
    deps: [P24W]
  - id: E02
    deps: [P25W]
  - id: E03
    deps: [P24M]
  - id: E04
    deps: [P25M]
  - id: E05
    deps: [P26W, H01]
  - id: P27
    deps: [E01, E02, E03, E04, E05]
checkpoints:
  - "N04 and N05 source candidates are reviewed and qualified before they become integration dependencies; draft PRs are never support claims."
  - "N05 DESIGN section 19 recovery contracts and reviewed native trust route precede staging, selection and child launch."
  - "N05 production imports remain dormant; fixtures execute in their own target gates, and N06 alone publishes selection after that platform's activation gates pass."
  - "Common N06 source may be prepared dormant; each production activation waits for its own N05 target gate and integrated platform gate."
  - "No N05 filesystem, lease or record I/O blocks the Node event loop; worker, memory, handle and child ownership persist through actual cleanup."
  - "Windows x64 and macOS ARM64 native gates use exact target binaries, normal user accounts, second-user denial and isolated native memory/fault execution."
  - "Windows and each WSL distribution retain separate daemons, mutable state and host IDs; native launch never falls back between environments."
  - "Each of five vendor cells has observed real client sessions, exact versions, truthful authority mode and recoverable unknown outcomes."
  - "No production release until the requested Windows/macOS CLI and Windows Claude Desktop integration is qualified; at most one release per America/New_York day, at end of day."
deferred:
  - Native hub installation and any change to hub exposure or trusted-LAN boundary
  - ChatGPT Desktop, Codex Desktop, macOS Claude Desktop, Windows ARM64 and Intel Mac support
  - Per-chat identity or private receipts within Windows Claude Desktop shared-source mode
  - Automatic shared-source fallback when a CLI conversation cannot be authenticated
  - Native idle wake, unsolicited turns, activity-hook delivery, tray UI and startup-at-login services
  - Windows/WSL daemon unification, shared state or cross-environment fallback
  - Automatic runtime garbage collection, repair, rollback, unknown-operation resend or outbox disposition
  - Reclassifying historical issue 9, 19, 22 or 25 and closing day-long, subnet or reboot gates without separate evidence
---

# Remaining native runtime and client delivery plan

This work plan sequences the approved [N05 technical design](tech-design.md) within the
[parent client plan](../desktop-platform-clients/plan.md) and its
[PRD](../desktop-platform-clients/prd.md). The N05 design handoff is `ready: true`.
The parent PRD is in the repository's typed format and supplies acceptance R1–R16.
The parent plan already defines N01–N23 and R01–R05; the nodes below expose the
unfinished critical path and its handoffs without replacing that plan or making new
architecture decisions. Read [DESIGN §19](../../DESIGN.md#19-implementation-decisions-and-open-questions),
[PROTOCOL](../../PROTOCOL.md#reserved-native-client-contracts),
[ARCHITECTURE](../../ARCHITECTURE.md), [ROADMAP](../../ROADMAP.md) and
[MVP acceptance](../../MVP_PLAN.md) before behavior changes.

## Evidence and execution policy

Approved design [PR #68](https://github.com/alex-voloshin-dev/kommutator/pull/68)
is merged. At plan authoring, [PR #69](https://github.com/alex-voloshin-dev/kommutator/pull/69)
(N04 private IPC), [#70](https://github.com/alex-voloshin-dev/kommutator/pull/70)
(retained read), [#71](https://github.com/alex-voloshin-dev/kommutator/pull/71)
(selection parser) and [#72](https://github.com/alex-voloshin-dev/kommutator/pull/72)
(two-worker scheduler) are **draft source candidates**. Their checks and reviews
are evidence to inspect at P01, not proof of merged N05, native install or production
support. N01–N03 are source foundations and N04 is still a reviewed integration gate;
none independently qualifies the Windows/macOS product cells. The installed baseline
remains 0.19.2 until independently checked otherwise.

Use separate isolated source worktrees and serialized integration for files shared by
N03/N04/N05. For code changes run Node 26.13.0/pnpm 12.18.0 frozen install and
ordered `pnpm -r build`, `pnpm -r typecheck`, `pnpm -r test`, then
`pnpm release:check` for packaging. Record first failures as well as successful
repeats. Native fault, crash and sanitizer suites run only on isolated target CI/VMs,
not this working host. A source merge or hosted primitive test does not activate a
runtime or qualify an actual vendor conversation. Keep active runtime contract 4,
schema 6 and Linux/WSL behavior unchanged until the separately reviewed N06 path.

## N05 substrate

### P01 — Reconcile the N04/N05 draft source chain

Inspect exact heads, reviews, CI and source ownership of #69–72. Resolve any
superseded branch or N04 bridge conflicts serially; rerun exact-head target checks.
Record implemented versus proposed APIs, including retained profile authority,
selection parser and scheduler. Do not treat review approval or a draft PR as a
production feature.

**Done:** a versioned inventory maps each reviewed source symbol, target result and
remaining gap to its exact commit; shared-file owners approve the integration order,
and no task below silently depends on an unmerged or incompatible bridge.

### F01W / F01M — Requalify the N02–N04 native foundation per target

Before an N05 target gate, execute the parent N02W/N02M process-witness and
lifetime-lease suite on Windows x64 (F01W) or macOS ARM64 (F01M), with the
matching N03 private-profile and N04 peer-verified IPC fixtures. A draft N04
PR or a Linux control success does not replace actual native execution.

**Done per target:** exact OS/SDK/compiler/runtime/source versions and first
failures are retained for process birth, lease contention/crash release,
unsafe path and second-user denial, private-file CAS, IPC peer evidence and
resource bounds. The target's N05 stage/launch gate may then use this
foundation only after an integrated-head rerun. P05 changes a shared N03/N04
bridge, so P10 repeats affected F01 fixtures on the exact P05/N05 target source
head; the other target remains independent.

### P02 — Record N05 recovery boundaries before mutation

Amend DESIGN §19 for staging ambiguity, launch descriptor/attempt, retained observation,
resource ownership and no automatic repair/retry. Reconcile relevant protocol and
executable schema only where behavior actually changes. Confirm the reviewed N04
private names and the N03 record semantics. This is the contract prerequisite required
by the N05 design, not an activation or schema bump.

**Done:** independent contract/security review approves the exact uncertainty,
ownership and error mapping; mismatched docs/schemas are resolved before dependent
code, and selection publication remains assigned to N06.

### P03 — Qualify protected signing and initial bootstrap trust

Establish the approved offline manifest signing route, release public-key handling,
exact bootstrap digest pins, and authenticated Windows/macOS distribution route.
Record a separate trust-route cell for Windows Claude CLI, Windows Codex CLI,
Windows Claude Desktop, macOS Claude CLI and macOS Codex CLI: vendor installer
provenance, bootstrap publisher/signature/notarization, loader policy and exact
artifact hash can differ even on one OS. P03 defines the matrix; P21–P23 verify
their own route before any real-client acceptance.
Produce known-answer and rejection vectors for the fixed RSA-3072-PSS format and
domain-separated exact manifest bytes. Verify publisher/signing/notarization and OS
loader prerequisites for each target; do not put private signing keys in source,
consumer artifacts or unprotected CI. If the prerequisite cannot be supplied, stop
the affected support cell and return the design for review rather than using hashes
as publisher authentication.

**Done:** two independent implementations verify matching vectors and wrong-key,
domain, target, signature length/salt and altered-manifest rejections; the exact
bootstrap distribution route is reviewed for each claimed installation route, with unavailable
policy recorded as a blocked cell.

### P04 — Build the bounded native manifest verifier

Implement the proposed shared bootstrap/addon verifier and production manifest
grammar as a dormant foundation. Verify trust before target/payload parsing and before
Node/addon execution; close the complete import/library/resource/notice payload,
pin Node 26.13.0/addon ABI/build and reject extra leaves, links, path collisions,
malformed encodings and over-limit input. Separate fixed production grammar from
synthetic test grammar. Reverify manifest and detached signature on restart/open.
Initialize only the proposed private `./runtime` facade, native initializer and
build/export seam; importing it must not start workers, stage files or launch
processes, and production modules must not import it during this dormant phase.

**Done:** source/security review and isolated control/target vectors prove rejection
before first payload execution, strict bounds and independent direct-addon validation;
the verifier accepts bundles without Git, compiler or global Node. No stage or selection
side effect occurs in this task. Import-only and malformed-verifier inputs
have no staging, worker-start or process side effect.

### P05 — Serialize the retained N03 worker bridge

Integrate the reviewed N04 profile bridge with private retained-native read,
bootstrap lease acquire/release and revision/CAS publication primitives. Preserve
N03 owner/ACL, local-filesystem, envelope, lock and durability rules. Split native
publication evidence from N-API result allocation before mutation. Keep every
filesystem/lease/record operation off the Node thread; no Promise executor or JS
worker may call the synchronous N03 facade. Retain worker/authority/handle/byte
credits through real completion after abort, close or deadline.

**Done:** independent review and native barrier tests show a live JS heartbeat
during blocked reads, lease acquire/release and CAS; late results cannot authorize
success or launch, uncertain postpublication evidence survives, and capacity returns
only after actual cleanup. No duplicate simplified CAS implementation is introduced.

### P06 — Stage and reopen immutable runtime images

Extend the existing `plugins/runtime` lifecycle with verified private
`.stage-<random128>` publication, metadata/signature leaves and exact source/target
closure checks. Use P05's retained bootstrap lease and worker I/O. Stage only;
never write `runtime/selected` here. A corrupt winner is left untouched, not repaired.
An uncertain rename/flush remains uncertain, and `open` reports only current
verified content, not proof of the earlier publication.

**Done:** bounded stage/open tests cover every size/path/handle limit, concurrent
winner reuse, crash points, cache deletion, fresh-process reopen and altered
metadata/extra-leaf denial. The staged image survives removal of a vendor cache,
while selected revision, active daemon and queued work are unchanged. Stage/open
reject forged, foreign and closed profile/image receivers before native I/O.

### P07 — Complete asynchronous selection observation

Expose dormant `./runtime` `readSelection` using the N03 `runtime/selected` record,
strict 4-KiB codec, held profile and P05 worker bridge. Enforce original 100-ms
maximum monotonic budget, two filesystem workers, one read/profile and no hidden
queue; launch reread has only its remaining budget. JS settlement checks terminal
state and live generation without blocking I/O. Reject malformed/stale/foreign
selection and unsupported trusted images with the design's static error mapping.

**Done:** target/control tests cover missing/busy/present, wrong profile/digest/
contract/schema, selection change, delayed JS delivery, profile close/replacement,
blocked native read with independent heartbeat, exhausted quotas and exact cleanup.
Forged, foreign or closed profile receivers fail before native I/O. No N05
selection write API or authority bypass exists.

### P08 — Constrain the first native bootstrap-to-Node launch

After verification, execute only the exact bundled Node and manifested fixed
`app/native-bootstrap-entry.mjs` with the reviewed clean environment, verified cwd,
null handles and platform loader policy. Reject caller flags, trailing arguments,
arbitrary entrypoints and inherited preload variables. This is a dormant controller
entry; N06 supplies its production lifecycle behavior later.

**Done:** exact-target poisoned-environment and hostile cwd/PATH/argv tests prove
unmanifested Node/preload code never executes before the fixed controller;
unsupported loader policy blocks the target. No generic command passthrough is added.

### P09 — Implement fixed daemon launch and retained attempts

Add private `launchDaemon` and `LaunchAttempt` with descriptor create-if-absent
before OS submission, selection reread/revision fence, fixed absolute Node/daemon
argv, clean environment and null stdio. Enforce 5,000-ms maximum, four pending
attempts, one/profile, no queue and unchanged deadline across worker phases.
Windows suspended creation must prove breakaway/no-job before resume; macOS must
qualify fixed spawn attributes and exact-PID bounded reaping. Preserve never-resumed,
possible-execution and uncertain cleanup separately. Retain 32 image/8 backing/
128 attempt/64 reaper/8,192 handle/64-MiB metadata limits and native ownership
through actual cleanup; no automatic respawn or daemon kill on attempt close.

**Done:** reviewed control fixtures show no launch after ambiguous descriptor CAS,
safe creation/resume/close/cancel races, exact argv/env/handle isolation, unrelated
child isolation and quota recovery. `created` means process creation only; no
readiness, singleton, registration or hub-connectivity claim is made. Forged,
foreign and closed image/attempt receivers cannot launch or observe another child.

### P10W / P10M — Qualify the N05 substrate on each native target

Run the full N05 corpus independently on Windows x64 (P10W) and macOS ARM64
(P10M), using exact pinned Node/addon/bootstrap/build identities. Windows checks
real job membership, denied/unknown breakaway, suspended cleanup, FILETIME and
sharing semantics. macOS checks actual SDK spawn extensions, signal policy,
standalone main-environment exact-PID reaper, parent exit/reparenting and loader
policy. Both check standard-user and second-user separation, Unicode paths,
payload trust, crash/cancel/blocked-kernel quotas and native memory behavior.
Before accepting this gate, rerun every F01 N02–N04 fixture affected by P05's
retained bridge changes on the exact integrated P05/N05 target source head;
an earlier F01 pass is baseline evidence, not a substitute for this rerun.

**Done per target:** source/security/memory review and isolated target CI/VM evidence
record first failures, sanitizer/fault runs, host/build/compiler/SDK/runtime hashes,
birth/process witnesses and unsupported cases in `spikes/RESULTS.md`. Linux control
or the other platform cannot substitute for this gate. The integrated-head F01
rerun passes before N05 signoff. No live local native fault
suite is required or authorized.

## N06 and product integration

### P11 — Confirm N06 activation contracts before coding

Use the approved [parent architecture §7](../desktop-platform-clients/tech-design.md)
and parent N06 task to review the selection-write, journal, singleton, readiness,
legacy migration and recovery contract. If a behavior or API is not actually
specified, return that gap to architecture and DESIGN §19 before implementation;
this planning document does not choose a new activation mechanism. Specifically,
P07's `readSelection` must not be treated as permission for N05 to publish it.

**Done:** a reviewed, implementable N06 contract names the writer, exact CAS/fence,
state transitions and recovery evidence for first setup, ordinary restart and
explicit upgrade; executable schema/protocol changes are tracked before coding.

### P12 — Implement common N06 singleton and activation lifecycle

Implement N06's selection publication, activation journal, private bootstrap/
lifetime/endpoint ownership, controller, readiness and explicit reconciliation.
This task produces dormant common source and isolated fixtures only; no native
production route or installed service activates before its own P10/P14 gate.
Distinguish first setup, lazy restart and upgrade. Inventory and persistently
quiesce legacy producers before migration; inspect raw target state and use checked
`VACUUM INTO` backup before schema changes. Never downgrade a state reader, erase
pending work, infer child readiness from P09 creation or activate after uncertain
CAS. Keep old Linux/WSL behavior and native/WSL selection independent.

**Done:** isolated state-machine/process matrix covers every journal boundary,
paused competitor, pre-schema crash, unknown owner, stale PID/birth, one-writer
recovery and wrapper uninstall. Exact 5,000-ms connect/hello budget and one
spawn remain; blocked or unknown work is retained. Native acceptance follows P14.

### P13 — Integrate bounded hub reconnect

Implement the parent N07 reviewed reconnect contract through the verified profile
and runtime, preserving persisted reservation, socket generation, backoff/jitter,
half-open and recovery CAS semantics. Separate transport liveness from storage
readiness and retain unknown operations without implicit resend.

**Done:** deterministic and isolated socket/crash tests pass with old Linux
regressions recorded; clock changes, late callbacks and lost replies never create
unreserved retries or new replay identity.

### P14W / P14M — Qualify integrated native core per platform

Run P12/P13 and all N02–N05 target fixtures on ordinary Windows x64 (P14W)
and macOS ARM64 (P14M). Windows plus one WSL distribution and two distinct WSL
distributions simultaneously retain separate daemons, private stores, endpoints,
selections and persisted host IDs; restart/update each independently. Mac verifies
survival after a supported terminal/GUI host exits and handles legacy birth formats
without guessing. Include second unprivileged account denial, offline/upgrade/crash
and exact bundle publisher acceptance. Exercise N06 legacy producer disablement
through a pre-schema target crash and unattended reboot on each claimed migration
route; if a route cannot pass, explicitly exclude it from the support cell and
document the supported manual recovery. An unrelated historical unattended hub
reboot gate is not closed by this client test.

**Done per target:** versioned real OS evidence proves one state writer/profile,
correct independent lifetimes, backups, access denial, recovery and usable hub
connection. This is the first platform-specific activation gate after P10W/P10M;
hosted administrator-only CI or a synthetic child is insufficient.

### P15A — Review the vendor MCP stdio execution boundary

The N05 bootstrap contract only fixes daemon provisioning with null stdio. Before
packaging a CLI or Desktop MCP route, review its own fixed verified controller,
bundle trust handoff, argv/environment, stdio transport, inherited handles and
process lifetime under supported host launch behavior. Do not use an arbitrary
manifest command, caller-supplied Node flags or an unverified fallback. Return
unresolved vendor launcher policy to architecture rather than silently copying
P08's daemon-only contract.

**Done:** independent security/API review records an implementable fixed MCP
stdio contract for each claimed route; isolated fixtures prove MCP stdout remains
protocol-only, required stdio survives, secrets/authority handles do not leak,
and unsupported host policies fail closed. Real vendor acceptance still belongs
to P24–P26.

### P15 — Native Claude CLI conversation adapter and packaging

Implement parent N08/N15 using verified native process birth, lifecycle generation,
current hook evidence, project context, fixed vendor launch and supported CLI
installation/onboarding. Preserve same-cwd conversation separation, resume/clear,
supersession, fork/liveness and retained-operation fences. No environment ID or
cwd alone establishes authority; missing binding fails closed, never falling back
to shared Desktop mode. Activity delivery remains deferred.

**Done:** reviewed Linux/control fixtures pass with no environment/cwd
identity substitution. Both native package smoke definitions are reviewed. The common
package recipe, private setup and instructions require no Git/compiler/global
Node/manual config editing, but actual native package execution, cache-removal,
mixed-version and wrapper-only-uninstall checks belong to P22W/P22M.

### P16 — Native Codex CLI root adapter and packaging

Implement parent N09/N16 with per-call root metadata, trusted project context,
exact process evidence, bounded root pool/lookup and fork rejection. Package a
fixed supported MCP route and private onboarding, retaining host-controlled
plugin/hook trust. Missing or ambiguous registration remains actionable.

**Done:** reviewed control fixtures show separate
same-project roots, resume/reconnect, metadata/process fences and retained
outcomes. Both native package smoke definitions are reviewed. The common package recipe and onboarding require no manual config
editing or shared-source adoption. Actual clean-PATH native package execution,
update and uninstall checks belong to P23W/P23M.

### P17 — Preserve hub shared-source scope and compatibility

Inventory current source (including hub schema 9 and the existing shared-source
registration/feature negotiation) against parent N10. Qualify the dedicated
immutable source kind/scope and implement only verified gaps, without changing
hub exposure. Check generic session adoption, invalid combinations and scope
changes while preserving old clients, replay and hub-derived authorship.
This hub increment is independent of N06 runtime activation and may proceed
in parallel after the current source chain has been inventoried.

**Done:** schema backup/migration, old-client parser/list/address compatibility,
new feature negotiation, wrong-kind registration and separate source identity pass.
No Desktop shared admission is enabled merely by a hub update.

### H01 — Install and identify a feature-capable candidate hub

Install the exact P17 candidate hub into an isolated qualification environment
before P26W's real A/B/A Desktop calls. Confirm `shared-desktop-source-v1`
negotiation and immutable source scope through the actual running hub; record
its version, source commit and image/artifact hash. Do not broaden production
hub exposure or activate shared admission on the working hub here.

**Done:** a versioned candidate-hub preflight proves real feature negotiation,
schema compatibility and scope behavior; a missing feature blocks P26W rather
than producing a misleading vendor failure.

### P18 — Add private shared-source catalog and grant admission

Implement parent N11/N12: bounded catalog, prepared/enabled/revoked/retired
states, explicit project and opt-in, key epoch/revision/CAS, protected credential
publication and one-shot connection-bound HMAC challenge with native peer PID/
birth/profile evidence. Recheck state before pinning, every operation and after
awaits. This branch cannot accept CLI/hook assertions or an unbound local process.

**Done:** negative grant/profile/peer/replay/expiry/revoke races and catalog
crash/CAS cases pass; credential material never appears in MCP input/output/logs.
No opt-in or no negotiated hub support means no shared registration.

### P19 — Implement shared-source operations and recovery

Implement parent N13 with one common name/role/project/topics/inbox/receipts and
separate per-operation UUIDs; retain CAS, replay and uncertain work on reconnect.
Force wake off/capability none. Revoke denies new operations without deleting
already admitted or unknown work; do not claim a read by one chat proves another
chat or human read it.

**Done:** simultaneous synthetic A/B/A calls demonstrate common state, distinct
operation identities, retained outcomes across restart, revoked/retired isolation,
late callbacks and backlog disclosure. No per-chat attribution is fabricated.

### P20 — Package and explain Windows Claude Desktop shared mode

Implement parent N14's binary MCPB route, explicit source/project consent,
protected local grant, truthful shared labels in `whoami`, status, lists and
dashboard, and local revoke/project-change flow. Explain that every chat/mode
given access to the extension may act as the same source. Use fixed verified
bootstrap/controller and private setup; do not install hooks/native wake for
shared mode.

**Done:** common package/setup fixtures verify no source before opt-in, exact grant
scope, private origin and redaction, static policy/trust failures, version/readiness
and recovery instructions. Real GUI install and A/B/A chats remain P26W.

### P21 — Package Windows shared mode on its target

Build and smoke the P20 package on Windows x64 with qualified native binaries,
the actual extension install policy and a clean standard-user profile. Keep the
Desktop source distinct from P15 CLI bindings and other profiles.

**Done:** exact artifact hashes/signatures, clean install, cache independence,
grant revocation, denied policy, Unicode/spaces and mixed-version tests pass;
this still is not a real two-chat vendor acceptance. The Windows Desktop route's
own P03 publisher provenance and loader policy pass with this exact package.

### P22W / P22M — Run Claude CLI target authority fixtures

Execute parent N08W/N08M against the respective P15 artifact and exact target
foundation. Cover same-cwd conversations, resume/clear, stale environment, reused
PID, project, end tombstones, unknown/conflicting owner and hook process budget.

**Done per target:** native fixtures and actual installed package smoke preserve
distinct verified authorities and fail closed on missing evidence. Clean PATH,
private setup, spaces/Unicode, staged update, mixed-contract rejection,
plugin-cache independence and wrapper-only uninstall are exercised with the
exact target binary. The exact Windows/macOS Claude CLI P03 trust-route cell
passes, including publisher provenance and loader policy. Real vendor
conversation exchange remains P24W/P24M.

### P23W / P23M — Run Codex CLI target authority fixtures

Execute parent N09W/N09M against P16. Cover two roots, per-call metadata,
fork denial, resume/reconnect, process replacement and retained-operation access.

**Done per target:** exact native fixture evidence proves root separation and
bounded pool/lookup with a qualified package. Clean PATH, private setup,
spaces/Unicode, staged update, mixed-contract rejection, plugin-cache
independence and wrapper-only uninstall are exercised with the exact target
binary. The exact Windows/macOS Codex CLI P03 trust-route cell passes,
including publisher provenance and loader policy. Real vendor exchange remains
P25W/P25M.

### P24W / P25W / P24M / P25M — Accept real native CLI cells

Separately test actual Windows Claude CLI (P24W), Windows Codex CLI (P25W),
macOS Claude CLI (P24M) and macOS Codex CLI (P25M) on clean supported
vendor installations. Each cell uses its own P14 core and P22/P23 fixture.
Two real same-project conversations/roots perform direct/topic send/read,
membership and board CAS through the existing hub, with offline retained
operation lookup, crash/restart, one-client exit and versioned recovery.
Windows cells also observe an independently working WSL client.

**Done per cell:** exact app/build, mode, OS/build, architecture, MCP revision,
package/runtime hashes, publisher policy and real session IDs are recorded;
PRD R1–R11 pass or an unsupported workspace mode is explicitly excluded.
No fake metadata, synthetic child or other OS result substitutes for this gate.

### P26W — Accept real Windows Claude Desktop shared source

On the exact supported Windows GUI installation, explicitly opt in to one
source/project and conduct two real chats in A/B/A order, including simultaneous
calls, common receipt changes, topic/board CAS, extension restart and revoke.
Use H01's running candidate hub and record its exact version/hash alongside
the Desktop app and extension evidence; a changed hub build requires a new
preflight and affected A/B/A rerun.
Test any exposed Code/Chat modes as one scope and verify CLI conversations
remain separate. Missing per-chat metadata is a documented limitation, not a
reason to guess chat identity.

**Done:** PRD R12–R16 and applicable R1/R3–R11 have versioned screenshots/
tool results and negative grant/profile/second-user checks; source labels are
truthful, no chat is falsely attributed and unknown outcomes are recoverable.

### E01–E05 — Approve release eligibility for each support cell

Independently verify candidate release eligibility for Windows Claude CLI (E01),
Windows Codex CLI (E02), macOS Claude CLI (E03), macOS Codex CLI (E04), and
Windows Claude Desktop shared source (E05). Use the parent R01–R05 acceptance
conditions, including actual vendor evidence, exact publisher route and package,
version-matched installation/update/recovery/uninstall/limitations documentation,
candidate archive integrity, private setup, second-user denial and known issue
disclosure. E05 also verifies the exact H01 candidate hub used by P26W
still negotiates `shared-desktop-source-v1` and
distinguishes source scope before granting access; source code presence or a
schema number alone does not prove the deployed behavior. A different build
invalidates P26W until its preflight and affected A/B/A calls are rerun. P27 checks the
production hub's version and feature before shared-source admission.

**Done per cell:** an independent reviewer signs off an exact support matrix
row with target hashes, installation route, observed vendor session or shared
source, candidate hub feature/version evidence, open exclusions and reproduced failures.
Before signing, rerun affected P14W/P14M native-core cases on the exact candidate
release head after any shared-code, hub, package or activation change; record
the exact head and invalidate a cell signoff if a subsequent change affects it.
An unavailable cell remains blocked; another cell's eligibility is unaffected.
These gates authorize no publication on their own under the current owner hold.

### P27 — Qualify combined integration and hold one production release

Reconcile all five actual vendor cells and the common daemon on both platforms.
Run ordered repository checks, packaging, independent correctness/security review,
native target CI/VM memory checks and public clean-install probes. Preserve the
local failure history and exact target versions. Recheck the signed-off P14W/P14M
core evidence on the exact immutable release head; if any subsequent shared-code
change invalidated a signoff, rerun that platform's affected cases and E gate
before publication. Do not publish until the requested
Windows/macOS CLI and Windows Desktop integration is complete; if one cell cannot
qualify, report the blocker and seek an explicit scope decision instead of silently
shipping a smaller support claim. The parent plan's R01–R05 remain independent
**eligibility** checks, but the owner's later instruction to wait for integration
of all requested platforms is the current production-release hold; this plan
does not change the per-cell acceptance contracts. When approved for release, follow
`docs/LOCAL_RELEASE_DEPLOY.md`, announce maintenance, keep assets/catalogs aligned,
perform one pinned local rollout, and verify health, databases/backups, checkpoint
and timer. No more than one release per America/New_York calendar day, at day end.

**Done:** all supported cell claims link to first-party observed evidence and
limitations; public assets/checksums and actual installed MCP versions match;
hub/daemon health and retained work are independently checked; release and
rollout are announced once in `topic:kommutator-feedback`. Before opening
production shared-source admission, verify the upgraded hub negotiates the
feature and reports the correct immutable scope. This task is a future
gate, not authorization or evidence of a release now.

## Coverage and dependency checks

| Design or parent owner | Plan nodes | Qualification boundary |
| --- | --- | --- |
| N02–N04 platform foundations | P01, F01W/F01M | P10W/P10M and P14W/P14M |
| D1 bootstrap trust, signing, fixed first Node/controller | P03–P04, P08 | P10W/P10M and distribution routes |
| D2 bounded staging/open, metadata, N03 selection codec and workers | P05–P07 | P10W/P10M; N06 alone writes selection |
| D3 fixed OS launch, attempts, reaper, job/session policy | P09 | P10W/P10M, P14W/P14M |
| N06 activation, journal, singleton, migration | P11–P12 | P14W/P14M |
| N07 reconnect and N08/N09 CLI adapters/packages | P13, P15A–P16, P22–P23 | P24/P25 native cells |
| N10–N14 shared Desktop scope, grant, operations and package | P17–P21, H01 | P26W real two-chat cell |
| Parent N17–N23 and R01–R05 support claims | P14W/P14M, P24–P26, E01–E05, P27 | Per-cell eligibility, then combined release hold |

All task dependencies are hard build/qualification gates. P10W and P10M,
P14W and P14M, and the four CLI cells can run independently after their own
prerequisites. Host availability or vendor-policy denial is recorded as a blocked
cell, never replaced with another OS's result. Windows and each WSL distribution
have distinct profile, daemon, selection, IPC, state and host IDs. No shipped
support claim follows automatically from this documentation PR.
