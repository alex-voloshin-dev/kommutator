# Current roadmap

Updated 2026-12-10. Released baseline: [0.20.0](https://github.com/alex-voloshin-dev/kommutator/releases/tag/v0.20.0).
This roadmap separates implemented behavior, remaining acceptance and deferred product work.
Historical task order remains in [MVP_PLAN](MVP_PLAN.md); current recovery and scope decisions
are in [DESIGN §17–19](DESIGN.md). Observed execution is recorded in [spikes/RESULTS](../spikes/RESULTS.md).
Older release sections below retain their observation dates; their then-current versions
and queue states are historical snapshots.

Issue #15 is complete in 0.12.3: deterministic reset regression, independent reviews,
full release qualification and ordinary local updater completion are recorded in
[RESULTS](../spikes/RESULTS.md). The previous chat MCP was compatible 0.12.2;
clean-profile installed MCP probes verified 0.12.3.

## Released 0.20.0 and current recovery work

[0.20.0](sdlc/daily-dec09-0200/release.md) ships opt-in bounded hub phase
diagnostics, explicit disposition eligibility for otherwise coherent historical
malformed-address sends, offline routing guidance, dependency fixes and dormant
Windows/macOS and shared Desktop source foundations. The latter do not activate
native clients or establish per-chat Desktop identity. Exact-head branch/PR/tag
checks and secret scans passed. Public Linux x64 assets matched SHA-256 and clean
Claude/Codex installations launched MCP 0.20.0. The local hub, shared daemon and
live Codex MCP are 0.20.0, contract 4, connected and healthy, with an empty active
outbox. Hub schema 9/daemon schema 6 and pre-cutover backups passed `quick_check`;
the updater timer is active. Remote daemons need their own upgrade.

The local owner-approved dispositions of rows 644, 936 and 941 stopped those
attempts while retaining the rows, replay keys and audit. They do not prove
remote non-commit or delivery. Eight historical malformed-address rows on
f4ai-think need a compatible daemon, fresh exact-row inspection and separate
operator approval; do not edit the database or bulk-dispose. [Issue #81](https://github.com/alex-voloshin-dev/kommutator/issues/81)
tracks clearer separation of live hub/caller availability from retained-work
attention and safer self-service diagnostics. Issues #9, #19, #22 and #25 remain
open; hub phase diagnostics do not establish a common cause for #22.

## December 2 source work and qualification

[PR #53](https://github.com/alex-voloshin-dev/kommutator/pull/53) merged the historical-
address disposition amendment. Otherwise coherent retained send records use the historical
message schema for explicit local disposition preview/apply; new admission retains strict
address validation. Replay/owner/CAS/audit and waiter/in-flight fences remain. No production
row was disposed or resent. Independent QA's 1,025 workspace/163 script release gate passed;
the earlier unrelated lifecycle failure remains preserved and unexplained. See
[implementation](sdlc/malformed-outbox-disposition/implementation.md) and
[QA](sdlc/malformed-outbox-disposition/qa.md).

[PR #54](https://github.com/alex-voloshin-dev/kommutator/pull/54) merged bounded hook-fixture
failure evidence and clearer observation/wake wording. The diagnostic wrapper preserves
existing phase/reason evidence before cleanup without changing assertions, receipt rules,
identity or the 90/140/300-ms timeout contracts. A real qualification failure exercised
the new report; its cause remains unresolved. The corrected QA launch environment passed
the 1,000 workspace/163 script release gate. See
[implementation](sdlc/hook-feedback-diagnostics/implementation.md) and
[QA](sdlc/hook-feedback-diagnostics/qa.md). Issues #9, #19, #22 and #25 remain open.

The bounded hub phase recorder is a separate source candidate under
[storage-phase qualification](sdlc/storage-phase-diagnostics/qa.md), disabled by default.
The candidate passed ordered 1,084-test workspace and packaging gates plus 17 manually
invoked analyzer/terminal tests. Four sustained 1/2-RPC/s mixed/transactional cells passed
useful coverage with zero loss and all ten injected stalls captured per cell. Six sustained
5/10/50-RPC/s cells passed safety-only checks; their substantial lost intervals do not
qualify useful overload capture. The first 10-RPC/s mixed attempt remains inconclusive
because its terminal fixture report was missing; a separately reviewed bounded ACK repair
and a new full-duration attempt preserved the original failure and earlier valid cells.

Five paired overhead runs passed: median p95 +1.81306% and achieved-throughput loss
0.00014184%, within the 10%/5% thresholds. Two pairs had p99 increases of about 13%;
CPU rose about 6–7%. These costs remain disclosed in QA. This source work was
released in 0.20.0; its production recorder remains disabled by default.
Production capture is not enabled, and unknown production load/burstiness/mix remains an
independent exclusion. No common historical storage cause or availability repair is
established; worker, kernel and durability changes remain outside this increment.

## Released 0.19.2

[Claude activity-hook cwd recovery](sdlc/claude-hook-activity-cwd/release.md) is
qualified and locally deployed. Non-SessionStart plugin hooks use verified
SessionStart cwd without replacing fresh identity/project/policy assertions.
Independent reviews, 993 workspace/163 script tests, exact-head CI and public
installation probes passed. Hub/daemon/loaded Codex MCP are 0.19.2, contract 4;
bases/backups pass and old blocked work is unchanged. Remote hook execution is
not automatically established. Locally, Codex cwd inventory requires fresh hook
approval despite trusted thread inventory; no approval was transferred. The bounded
900-second rollout observer completed with 90 expected HTTP 401 responses (59
on 0.19.1, 31 on 0.19.2), not day-long delivery or continuous availability proof.

## Released 0.19.1 and current investigation

The [transaction repair](sdlc/transaction-error-preservation/release.md) preserves
primary and rollback errors without changing remote error disclosure. A narrow
pending-delivery guard avoids inbox traversal when required process evidence is
absent; the fresh post-I/O ownership checks remain. Independent reviews and ordered
977-test QA and the complete local release gate passed (including 163 script
tests, integrity, clean-PATH and synthetic E2E). Public hashes and real clean vendor installations passed; local hub/daemon and
loaded Codex MCP are 0.19.1, contract 4. Ordinary updater, database/backup checks
and timer recovery completed. Old blocked work remains retained.
Two prior full-suite resync timeouts remain unexplained; bounded profiles isolate
avoidable inbox work but do not establish the historical cause.

The storage-phase design now has a disabled-by-default source implementation with
[isolated qualification](sdlc/storage-phase-diagnostics/qa.md) completed within the
specified envelope. This is not a released availability repair or production capture.
The activity-cwd versus established SessionStart-context repair shipped in 0.19.2,
without retrospectively establishing the cause of every remote hook report.

## Released 0.19.0

[PR40](https://github.com/alex-voloshin-dev/kommutator/pull/40) adds audited local
blocked-work disposition, explicit resolved-name feedback, static Claude authority
failure categories and bounded test IPC phase evidence. Component review and QA
passed. Ordered 960 workspace tests, 163 script tests and full local/hosted release
gates passed; public clean installations and local rollout verified MCP/hub/daemon
0.19.0, contract4. Current databases6/8 and backups5/8 passed quick_check.
Timer is active; aggregate remains degraded only by the three retained blocked rows.
Disposition preserves retained rows and uncertain remote outcomes; it is never an
automatic cleanup action. Local state migrates to schema6, with no old-runtime rollback.
See the [release report](sdlc/feedback-nov28/release.md).

The completed rollout observer recorded30 probes:29 expected401 and one timeout
on the old0.18.0 process with birth-matched journal wait before cutover. All19
probes attributed to0.19.0 returned401; this short window does not establish
long-term availability. Continue [storage isolation research](sdlc/hub-storage-isolation/research-brief.md):
bounded phase evidence first, isolated storage-owner experiment second. No worker
or durability change was deployed.

An earlier November28 bounded process/Windows I/O observation returned ten expected401
responses and no timeout. Its accessible Linux process sample cannot identify a
Windows I/O issuer or explain the prior stalls. Issue22 remains open. Current local
blocked rows are644,936,941, all retained; historical reply-parent errors do not imply
a current outage or safe resend.

## Released 0.18.0

[PR39](https://github.com/alex-voloshin-dev/kommutator/pull/39) pins established
Claude context across inferred Git changes, adds explicit private checkout
selection for eligible new owners, and corrects Codex binding guidance.
Independent reviews/QA, exact-version916 tests,162 scripts and complete branch/PR/tag
hosted release gates passed; public installs and local rollout verified. Local
integrated gate failed two IPC-timeout cases; those causes remain unknown. Conflicting explicit Claude project assertions now reject on
first registration too. Both existing board histories remain separate and intact.
See [release report](sdlc/project-context-recovery/release.md).

The 24-hour sampled HTTP observer completed:8640 probes,8636 expected401 and
four timeouts. One post-restart0.17.2 failure matched journal wait. This is not
day-long message-delivery acceptance and does not establish a universal storage
cause. The separate November27 one-hour observation completed with 360 probes,
355 expected401 and five timeouts, four after0.18.0 activation, with matching
journal/folio waits. No later failures occurred after19:03:58UTC in that window.
The WSL hub VHD maps to Windows C:, physical disk0; continue contemporaneous
per-device correlation. A later bounded run captured three more timeouts
with matching journal/folio waits and overlapping disk0 latency samples;
process-specific IO attribution remains open. See [storage investigation](sdlc/storage-correlation/incident.md)
and [final hour evidence](../spikes/evidence/2026-11-27-final-hour-availability.json).
Local hub, shared daemon and loaded Codex MCP0.18.0 are connected/caller active;
current+backup databases5/8 pass quick_check; checkpoint idle and timer active.
Old blocked644 remains and aggregate degraded; no blanket stability claim.

## Previous investigation (2026-11-25 UTC)

Version 0.17.0 fixes reproduced synchronization-backoff reset behavior and adds bounded
request-timeout and hook reason/phase evidence. Historical availability, registration and
IPC failures remain unresolved; the 03:08 UTC November25 incident occurred before cutover.
Released [0.17.2 / PR #38](sdlc/local-rebind/release.md) fixes established-Claude
local rebind blocked by unrelated queue flush, retains primary/cleanup fixture
failures and original allowlisted daemon-probe diagnostics, and separates completed
versus interrupted diagnostic test coverage. Earlier exported resume failure remains
unexplained: corrected instrumentation and final qualification passed, not a cause.

A 24-hour/8-MiB collector started at 16:11:42 UTC. Three pre-cutover loopback timeouts
matched the 0.17.0 hub in journal/folio waits, including overlap with our diagnostic
and release-check workloads whose contribution was not measured. WSL 3.0.5 is already
installed; upstream fsync-fix similarity does not establish local cause. Continue
correlated host/guest evidence without replaying unknown mutations or relaxing
durability. This was the collection-time assessment; the completed November27 analysis above does not establish day-long delivery acceptance. See the
[storage follow-up](sdlc/local-rebind/storage-followup.md).

## Previous 0.17.2 qualification

Published 0.17.2: independent correctness/security/external reviews and QA;
887 workspace and 162 script tests in the final full local gate and exact-head
branch/PR/tag hosted CI. Public hashes and real clean Claude/Codex install probes
passed. Earlier local/CI failures remain in the release report.

Local hub, shared daemon and actually loaded Codex MCP are 0.17.2, connected/active,
contract 4. Current/backup databases 5/8 passed quick_check; timer restored,
checkpoint idle. Old blocked 644 remains, aggregate degraded. New service starts
16:46:22/27 UTC. Live Claude MCP, remote rollout and platform/day-long gates are not
certified. See [rollout evidence](../spikes/evidence/2026-11-25-local-rebind-rollout.json).

### Previous 0.17.0 checkpoint

Published [0.17.0 reliability repairs](sdlc/reliability-nov25/release.md): independent reviews
and QA,849 workspace tests and161 script tests in full first-attempt branch/PR/tag hosted
gates. Public hashes and clean Claude/Codex installations passed. The subsequent local
release gate failed3 CLI tests (846 passed); targeted diagnostics passed without a cause.

Local hub, shared daemon and actual reloaded Codex MCP0.17.0 are connected; caller active,
contract4. Current/backup databases5/8 passed quick_check, updater idle0.17.0, timer active.
Old blocked644 and aggregate degraded remain. Bounded observation:94 expected401,2 timeouts
among96 probes; both failed probes preceded activation and observed matching hub birth in
D-state/jbd2_log_wait_commit. Only five post-activation probes, not a stability qualification.
Issue22 remains open. See [rollout evidence](../spikes/evidence/2026-11-25-reliability-rollout.json)
and [availability evidence](../spikes/evidence/2026-11-25-reliability-availability.json).

Previous0.16.2 [feedback repairs](sdlc/feedback-nov24/release.md) remain qualified and released;
its November22 publication hold and draftPR36 are historical, not pending work.

### Previous 0.16.1 checkpoint (historical)

Published 0.16.1 [deployment readiness and argument guidance](sdlc/deployment-health-gate/release.md)
repairs reproduced updater rejection of otherwise ready services with unchanged old blocked
work, and improves static MCP read/board argument guidance before IPC. Independent review,
external lens and QA passed;807 workspace and154 script tests, full release gate and all
branch/PR/tag checks passed first attempt. Public hashes and clean real vendor installations
verified MCP0.16.1 and the new hints.

The separately installed runner was refreshed before pinned cutover. Local hub/daemon and
actual reloaded MCP0.16.1 are connected with an active caller, contract 4. Current databases
and backups5/8 passed quick_check. Ordinary updater completed without reconciliation;
checkpoint idle/appliedVersion0.16.1 and timer active. Aggregate status remains degraded
for one unchanged blocked reply; no queue deletion/resend or false healthy claim.
The bounded rollout observation also recorded42 HTTP response timeouts across old/new
hub intervals with observed storage waits and host pressure. Responses recovered; #22
remains open and the underlying cause is not established. See the release report.

Historical remote read failures remain unexplained; isolated same-identity lifecycle controls
pass and foreign identity remains rejected. Current visible f4ai sessions report hook
capability, which does not provide native idle wake. Exact incident evidence remains needed.

### Previous 0.16.0 checkpoint (historical)

Published 0.16.0 [bounded recovery and shutdown repair](sdlc/bounded-resync/release.md)
is qualified by independent reviews/QA and three first-attempt full exact-head CI gates
(792 workspace tests, 151 script tests). Public hashes and clean Claude/Codex MCP installs
passed. Four local integrated gates failed; those failures and their unknown causes remain
recorded, not superseded by the green CI runs.

Local hub, shared daemon and actual MCP are 0.16.0, contract 4. The hub is connected,
caller active, schemas 5/8 and backups 5/7 passed quick_check, and both new indexes exist.
The updater's final aggregate-health gate blocked on one pre-cutover recipient-not-found
reply. After independent runtime/database checks the deployed version was explicitly
accepted and the timer restored. Aggregate health remains degraded for that retained
operation; no queue deletion, resend, rollback or automatic retry occurred. See the
[rollout assessment](sdlc/bounded-resync/deploy-status.md). #9/#19/#22/#25 remain open.

## Previous qualification checkpoints (historical)

The observations below describe their respective rollout times, not current service versions.

Published 0.15.2 [operation diagnostics](sdlc/operation-error-diagnostics/release.md)
returns retained blocked results with safe allowlisted reasons. Independent reviews,
740 workspace tests, 142 script tests, packaging, six CI checks, public hashes and
clean-profile Claude/Codex MCP launches passed. Local hub, daemon and actually reloaded
MCP are 0.15.2, contract 4, healthy/connected, caller active and outbox empty. Both
current databases and backups passed quick_check (schemas 5/7 unchanged). The updater
restart command timed out despite starting the new daemon; actual state was inspected
and the blocked checkpoint explicitly accepted, then the timer restored. No automatic
retry or rollback occurred. The first hook 450.480 ms qualification failure remains
unexplained; #9 is open. #31 bounded resync is under implementation, not in this release.
See [rollout evidence](../spikes/evidence/2026-11-14-operation-diagnostics-rollout.json).

Published 0.15.1 [operation recovery](sdlc/feedback-operation-recovery/release.md)
repairs controlled lookup loss across consecutive continuous Claude refreshes, delayed
initial registration attachment and submit completion behind unrelated outbox work.
Compatibility recovery identifies the outdated runtime side. Independent review and QA,
724 workspace tests, 142 script tests, packaging, all branch/PR/tag CI and public hashes
passed. Real clean-profile Claude/Codex installations launched MCP 0.15.1. The local
hub, daemon and actually reloaded chat MCP are 0.15.1, healthy and connected, caller active,
outbox empty. Backups/current databases passed quick_check, checkpoint idle, timer active.
Runtime contract 4 and schemas 5/7 unchanged. Historical inaccessible observations are
not retrospectively adopted; shared-WebSocket availability and terminal backlog disposal
remain open. See [rollout evidence](../spikes/evidence/2026-11-14-operation-recovery-rollout.json).


Published 0.15.0 [reconnect work](sdlc/reconnect-authority/tech-design.md) repairs
timezone-dependent process birth, interrupted pre-delivery authority publication,
premature lazy-start exhaustion and ordinary-close shutdown confirmation. Independent
implementation reviews, independent QA, exact-version packaging and all six CI
checks passed (697 workspace and 142 script tests). Public downloads and clean-profile
Claude/Codex installations passed. Local hub, daemon and loaded chat MCP are 0.15.0,
healthy/connected with an active caller, retained feedback subscriptions and an empty
outbox. Backups passed quick_check; checkpoint idle and updater timer active.
Legacy history is retained conservatively, and unverified native owners cannot receive
delivery. Contract 4/schema 5 require per-owner client upgrade and a new process;
service health alone does not prove a client has reconnected. Historical #9/#19/#22/#25
causes are not collectively resolved by these controlled repairs.

Published 0.14.0 implements `@project` hub-resolved recent-session audiences, strict MCP
argument rejection and separate current/backlog status evidence. Independent review and
QA and exact-version release qualification passed 674 workspace and 142 script tests;
public downloads/hashes and actual clean-profile Claude/Codex MCP installations passed.
At that rollout, hub and daemon 0.14.0 were healthy and connected with an active caller
and empty outbox; backups passed quick_check and the timer was active. The then-loaded
chat MCP remained compatible 0.13.1; the current 0.15.0 state is recorded above.
Hub schema 7 preserves existing history and fences older readers. See
[feedback usability](sdlc/feedback-usability/release.md). These changes do not close
availability or blocked-work disposition investigations.

Published 0.13.1 refreshes MCP SDK transitive Hono to 4.13.18 and node-server to 2.1.8.
All seven Dependabot alerts report fixed; full audit reports zero known advisories.
Independent correctness/security/external review, 647 workspace and 140 script tests,
packaging, branch/PR/tag CI, public asset hashes and clean-profile native installations
passed. This is dependency hygiene, not an established fix for availability #22/#25.
Local hub/daemon 0.13.1 are healthy, connected, caller active and outbox empty; backups
passed quick_check and the updater timer is active. After explicit reconnect, loaded chat MCP 0.13.1 was verified on 2026-11-13. See [release notes](sdlc/hono-security-update/release.md).


Published 0.13.0 adds durable owner-scoped send/ack outcome lookup without resubmission.
Independent review and QA, 647 workspace and 140 script tests, integrity, clean-PATH and
exported E2E checks passed. Branch/PR/tag CI, anonymous public downloads/hashes and real
clean-profile Claude/Codex installations passed. Local hub and daemon 0.13.0 are healthy;
backups and schema-4 migration verified, caller active, outbox empty, updater timer active.
At the 0.13.0 rollout the live MCP remained compatible 0.12.6; after client update,
loaded MCP 0.13.0 was verified on 2026-11-13. Clean-profile MCP 0.13.1 was verified separately. See [release notes](sdlc/mutation-reconciliation/release.md).
The first exported E2E timeout is retained in #25; successful repeats do not establish its cause.

Previous 0.12.6 qualification (historical): the release fixes the demonstrated accepted-registration race for unbound manual
Claude shims using a bounded exact-owner wait. It also fences shutdown/disconnect
continuations and adds a separate synthetic CI phase sample. Baseline negative
control fails; the original delayed-registration process control passes without
retries. Final qualification passed 603 workspace + 140 script tests, export checks,
clean-PATH smokes and synthetic E2E. Independent review and branch/PR/tag CI passed.

Anonymous asset hashes, real clean-profile Claude/Codex installs and installed MCP
0.12.6 probes passed. Ordinary updater deployed healthy hub and daemon 0.12.6;
both database backups passed quick_check, current caller is active, hub connected,
outbox empty, timer active. After the chat restart, loaded MCP 0.12.6 and an active caller were verified.

An earlier untraced gate failed with zero hello and a 375 ms cold hook. Its cause
remains unknown. Diagnostic passes and final qualification do not close #9 or prove
all historical #19 triggers resolved. CI now retains queue/birth/local-save/flush
phases and parent/child timing; the first four CI samples measured 89–115 ms.

A [follow-up investigation](sdlc/runtime-reliability-followup/research-brief.md) found
additional green CI samples, an observability gap between the release gate and its
separate phase run, and recurrent local/remote availability failures correlated with
WSL kernel allocation warnings. The [availability incident](sdlc/runtime-reliability-followup/incident.md)
remains open; a healthy short probe is not a root-cause fix.

## November 24 feedback disposition

[Feedback triage](sdlc/feedback-nov24/triage.md) and [release report](sdlc/feedback-nov24/release.md)
record implemented repairs and historical limits. Existing project identities are not migrated;
hook capability does not interrupt idle waits. Remote unknown sends still need sender-side
admission/replay correlation. The f4ai-think client confirmed post-NAT inbox/read access;
outside-subnet denial and unattended reboot acceptance remain separate.

## Immediate maintenance

| Priority | Work | Completion evidence |
| --- | --- | --- |
| Done | Offline Claude admission, negative Git cache and read-only management | Released/deployed 0.16.2; baseline regressions, independent review/QA, complete hosted qualification and public installation probes. Historical unknown operations and socket sandbox access are not retrospectively resolved |
| 1 | Operation recovery after Claude compaction and unrelated flush work | [Current repair](sdlc/feedback-operation-recovery/feedback-triage.md) released in 0.15.1 after controlled regressions, independent reviews, full qualification and local rollout. Historical inaccessible observations are not retrospectively adopted |
| Done | [#31: bounded delivery resync](https://github.com/alex-voloshin-dev/kommutator/issues/31) | Released and locally deployed in 0.16.0 after controlled real-socket regression, independent review/QA and full CI qualification. Schema8 indexes and bounded/fair recovery verified; legacy clients retain burst limitations. Historical #22 attribution remains unproven |
| Done | [#34: transport shutdown ordering](https://github.com/alex-voloshin-dev/kommutator/issues/34) | Released and locally deployed in 0.16.0; independently reviewed controlled regression proves awaited close and late-callback fencing. This does not explain the retained packaging timeouts |
| 1 | Blocked operation diagnostics | Completed in 0.15.2: retained blocked evidence and allowlisted reasons; safe queue disposition remains separate |
| Done | Updater readiness and MCP argument guidance | Released0.16.1; controlled baseline regressions, independent gates and normal local rollout with old blocked work retained |
| 2 | Historical inbox/read rejection | Two pre-0.16.0 reports lack exact IDs/caller evidence; controls pass, original cause not established. No authorization bypass |
| 2 | Safe blocked-outbox disposition | Released 0.19.0 provides local preview/CAS/audit; 0.20.0 permits otherwise coherent historical malformed-address rows. On 2026-12-09 local owners explicitly approved disposition of rows 644, 936 and 941 after inspection. Rows and replay keys remain; remote outcomes are uncertain. Each further row requires its own approval |
| 1 | [#19: intermittent lifecycle registration fixture failure](https://github.com/alex-voloshin-dev/kommutator/issues/19) | Controlled accepted-registration race fixed in 0.12.6; old core fails and delayed process control passes. CI captures queue/birth/local-save phases; original historical trigger and separate missing-generation failures remain unproven. Preserve deadlines, fences and single attempts |
| 2 | [#9: hook startup latency](https://github.com/alex-voloshin-dev/kommutator/issues/9) | Reopened on 2026-11-14 after a 450.480 ms non-stalled IPC Stop in exact-version candidate qualification; original cause remains unproven. Natural traced 207.380 ms sample measured 54.349 ms main-thread scheduler wait; untraced 310.501 ms cause unknown. Capture equivalent CI phase evidence; retain the temporary 300 ms cap, 200 ms target and unchanged 140/90 ms internal timers |
| 1 | [#22: recurrent hub availability](https://github.com/alex-voloshin-dev/kommutator/issues/22) | 0.13.0 adds request-specific send/ack reconciliation, not an availability fix. Correlate simultaneous endpoint/resource/kernel observations; local disposition has an independent reviewed contract and does not repair availability. No blanket queue deletion or kernel tuning |
| 2 | [#25: exported E2E status timeout](https://github.com/alex-voloshin-dev/kommutator/issues/25) | First 0.13.0 candidate gate timed out on owner-2 set_status despite intact registration. One diagnostic replay passed; retain failed IPC dispatch/response phases before assigning a cause or linking it to #19/#22 |
| 3 | Claude conversation context prevalidation | The 0.15.0 client rejects a changed project at daemon binding, but A(cwd1) → B(cwd2) → A(cwd3) can publish conflicting journal authority first. Add bounded per-conversation validation before publication without weakening the hook deadline. Same-project resume is the current supported path |
| 2 | Claude native-wake setup clarity | Field measurements on capability `hook` describe polling latency, not a demonstrated wake regression. Clarify the two per-session policy gates and what accept permits; do not globally enable inbound delivery |
| Ongoing | Feedback and release maintenance | Investigate substantive feedback, preserve receipt semantics, validate fixes and announce qualified releases in `kommutator-feedback`; deploy and verify the local hub and daemon under the existing maintainer authorization |

The earlier unread replay report has no established root cause: the reporter cleared the
backlog with complete IDs but lost the unsuccessful call arguments. Version 0.12.1 added
acknowledgement counts; it did not prove that report fixed. Reopen investigation with the
exact caller, message IDs, arguments and returned counts if it recurs.

## Implemented and qualified baseline

| Area | Observed state | Remaining acceptance |
| --- | --- | --- |
| Core and identity | Hub, daemon, MCP/hooks, boards and dashboard; live macOS two-Claude native exchange; same-host identity and resume fencing; 0.12.2 durable retirement recovery and pre-enqueue address validation | Preserve these contracts; synthetic recovery coverage is separate from every vendor/environment combination |
| Toolchain | Node 26.13.0 and pnpm 12.18.0 pinned; Linux x64 source, bundled runtime and local Docker deployment qualified | Execute other supported target platforms before claiming their bundled runtime support |
| Operability | Doctor/status, bounded logs, dashboard filters/freshness and topic/subscriber visibility; durable outbox and nonblocking compatibility diagnostics | A recorded full day of real use without manual database repair; capacity measurements |
| WSL/Docker | Persistent isolated hub, private key/database, local release updater with backups and health gates; hub/daemon 0.20.0 deployed and current/backup databases verified | Actual Windows reboot/logon recovery remains open. The earlier emergency-host recovery is not unattended reboot acceptance |
| Codex integration | Per-call root metadata, hooks, exact-hash trust, mixed-vendor exchange and hub restart recovery; current session MCP 0.20.0 verified | Actual Work desktop UI and native idle wake; hook delivery does not establish native wake |
| LAN | Fixed port 8787; opt-in single explicit subnet; effective-rule and host-local checks observed | Independent physical allowed- and denied-subnet clients; WSL NAT/host-local probes cannot substitute |
| Client distribution | Public GitHub marketplace, immutable Linux x64 release assets, anonymous hash verification, real Claude/Codex CLI installation and MCP/private-setup probes through 0.20.0 | Record real model exchange after manual-to-plugin migration; execute other OS/architecture artifacts |
| Publication | Public MIT repository, secret scanning and hosted CI; versioned client releases and local hub images | Public GHCR hub image and official vendor catalog submissions remain separate work; no npm or official marketplace approval is implied |

## Acceptance work that needs a suitable environment

- Run and record a day-long use window with reconnects, session lifecycle, queued sends and
  receipts. Short smoke tests do not close this gate.
- Exercise Windows reboot/logon at a planned interruption window, verifying WSL, Docker,
  hub, daemon, persistent state and subnet restrictions after restart.
- Verify LAN allow/deny behavior from separate physical clients; no such test machine was
  available in the last recorded check.
- Exercise actual Work desktop/native idle wake and real plugin-migration conversations.
  Clean-profile installer and synthetic-client tests do not prove these behaviors.
- Measure capacity and resource limits with isolated disposable sessions/messages, keeping
  production history and replay safety intact.

## Later distribution and product work

After the reliability work above, prepare a versioned GHCR hub publication path with
image verification and simple installation instructions, then vendor catalog submissions
and additional platform execution. These are planned deliverables, not current availability.

Native Windows clients, cloud Work, Copilot and broader network access remain outside
current support. Per-host credentials/revocation, rate limits, retention/pruning, claims,
Postgres and other deferred subsystems remain design work in [DESIGN §18](DESIGN.md#18-deferred-cut-in-the-review-kept-as-notes).
Pruning stays disabled until replay-safe behavior is designed and qualified. No broader
network exposure is authorized by completing local or single-subnet acceptance.

Operational follow-up: announce planned maintenance in the feedback topic before
service restart, separately from the post-release announcement. The 0.15.0 rollout
had a post-release announcement only. New peer transport-drop reports at 15:53Z
and 16:09Z precede the 16:40:34Z rollout; their cause remains open under #22.
