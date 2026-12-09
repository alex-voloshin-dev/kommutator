---
type: implementation
feature: native-private-ipc
status: in-progress
review_decision: changes
date: 2026-12-06
---

# N04 implementation candidate

This is a dormant implementation candidate, not production activation or a native
support claim. Base `a45d7f48527a2b1e845827d2be088490f979396a`; isolated branch
`feat/native-private-ipc`. The reviewed design and parent N04 remain the acceptance
contract. No daemon/CLI Linux transport, runtime contract, installation, service,
configuration, plugin or real queue is changed.

## Implemented source

- Private profile WeakMap/token extraction; retained native profile/daemon-lease
  capabilities with image-local identity checks, immutable metadata snapshots,
  atomic invalidation, held-chain lifetime and cleanup-only endpoint validation.
- Dormant `./ipc` typed facade, native argument/receiver validation, bounded
  operation tickets and fixed categories; original public profile API retained.
- Dedicated common reactor and two control workers, partitioned operation credits,
  connection/listener/admission limits, shared native/facade byte accounts,
  immutable deadlines and retained cancellation/cleanup ownership.
- Darwin native sockets/kqueue with principal/PID/birth evidence, socket metadata
  checks and ancillary-descriptor refusal; Windows overlapped pipes/private IOCP,
  protected DACL, exact client rights and retained/recycled first-instance ownership.
- Canonical bounded incremental client/server/confirmation/READY prelude and exact
  process witnesses. There is no session or shared-source authority in that prelude.
- One bounded TSFN wake, per-resource readiness/terminal state, EOF drainage and
  native request/frame-writer fencing. A public owned `uv_async_t` signals async
  cleanup completion on the Node loop without invoking JS during cleanup. Runtime
  ownership extends through late wrapper/credit finalization.
- Whole-frame UTF-8/newline adapter, native/facade copy accounting, queue and JSON
  complexity limits, monotonic outgoing request IDs and bounded preceding-response
  drainage. Serialized-byte limits are not exact V8 heap/RSS limits.
- Build/package/workflow and memory-suite source lists include the production IPC
  translation units. The isolated Windows native fixture is built separately.

The separately compiled Linux fault addon alone includes `KOM_IPC_CONTROL`, an
in-memory transport for common-state/lifetime controls. Its peer is explicitly this
process with its actual Linux self birth; it is not OS peer authentication or a Linux
production transport. Production Linux cannot enable it through an environment
variable. Ordinary Windows/macOS test addons use their actual native backends.

## Observed checks and retained failures

Pinned Node 26.13.0/pnpm 12.18.0 frozen dependency installation and protocol prerequisite
build passed. Native addon build and facade build/typecheck passed on Linux control.
The first integrated compile failed on `-Werror` indentation/unused-code diagnostics;
those were fixed, with no warning suppression.

An early profile bridge run passed 28/29: the foreign-addon control exposed identical
Node-API tags accepting a foreign image before later lease checks. An image-local
cookie fixed that boundary; the same corpus then passed 29/29. No test was weakened.

The first common reactor process corpus passed 10/10, including import/failed-connect/
final-close normal exit, prelude/roundtrip, idle profile/lease invalidation, preceding
bytes before EOF, native writer exclusion/newline validation, production Linux control
isolation, a separate deliberate keep-alive witness and forced worker cleanup.
The expanded aggregate passed 74/74: 14 native process controls (four initialization
failure stages and second-environment refusal included), 31 TypeScript facade/framing
controls and 29 profile controls. These are Linux control observations, not target
qualification. The idle keep-alive child is deliberately terminated and is never
counted as a normal-exit pass.

Scoped TypeScript review one independently reproduced two failures on its original
candidate: a legal 1-MiB frame coalesced with read-ahead exceeded the byte account, and
a timed-out ID could be reused such that an old reply settled a newer request. The
followup preserves bounded carry/held-frame ownership and burns monotonic outgoing
IDs; its isolated 40-control run passed. Two old fixture assumptions about ID 0/reuse
were updated for the explicitly approved private helper contract; their first failed
candidate run remains in the private review evidence. The final integrated standalone run passed 98 tests, with one explicit Windows-only
fixture skip on Linux (99 total). Native build and standalone typecheck passed
immediately before that run. These checks include the 40 updated TS controls.

Private command logs and scoped review evidence are under the parent-maintained
`dec04-native-clients` state directory, outside source. Frozen candidate `cb58a844613c102ebd950f227d857d82b692fa67` passed the ordered
workspace build → typecheck → test (1,132) → release:check (166 release controls).
These green baseline checks did not cover the nine verified major findings in
[implementation review one](review-implementation-1.md); that review requires changes.

The revision adds test-addon-only pause/snapshot controls. Instrumented original
source reproduced late admission/write success, stale readiness, a recheck-retirement
SIGSEGV, expired worker entry, admission credit release before publication, registry
slot reuse before removal and closed-state resurrection. The last two baseline
children emitted their assertion witnesses and then required timeout because cleanup
was broken; they are failures, not normal-exit passes. The refined initial revision
passed all nine race children, then thirteen including the full 256-connection registry,
eight-listener recovery, 32 MiB/2 MiB byte limits, 48 completion credits and live
worker readmission. An additional standalone eight-control-job saturation/recovery
case passed. The prior full focused aggregate passed 110 with one target-only skip. Subsequent hardening and the
integrated Darwin repair require another focused run before candidate freeze.

Common fixes retain admission credits/deadlines until publication, guard queued worker
entry, validate publication cancellation/deadlines, retain a checked peer snapshot,
use irreversible state transitions, validate callback authority, read only atomic
readiness on the JS thread and retain registry reservations until actual removal.
Windows first-instance recycling waits for the previous registry generation to be
removed. Native writes which completed before a late cancellation remain potentially
committed; rejection does not assert non-commitment.

The first macOS target run observed a freshly bound socket with mode 0755,
successfully changed it to 0600, then received `ENOENT` from
`acl_get_link_np(..., ACL_TYPE_EXTENDED)`. The previous verifier rejected that
ordinary absent-ACL result. The revision accepts it only when a volume
capability query confirms valid extended-security support and a separate
no-follow `getattrlistat` query relative to the held directory reports its
requested extended-security attribute absent, with an unchanged socket
device/inode, owner and private mode. An ACL getter error other than `ENOENT`,
an incomplete or unsupported capability/attribute response, a populated ACL,
or changed metadata still fails closed. The next macOS CI diagnostic showed
`getattrlistat` succeeded and returned a 32-byte response: the 24-byte length
and returned-attribute header plus one 8-byte `attrreference_t` slot. The
returned bitmap contained only `ATTR_CMN_RETURNED_ATTRS`, with no extended-
security bit. The verifier previously required exactly 24 bytes and rejected
this observed absent-ACL shape; it now requires exactly 32 and still rejects any
additional data. The existing explicit-grant fixture remains a
negative control. The [Darwin attribute API](https://keith.github.io/xcode-man-pages/getattrlist.2.html)
defines the returned-attributes bitmap and relative no-follow query; exact
target behavior still requires macOS CI execution. Apple documents the
[extended-security volume capability](https://developer.apple.com/documentation/foundation/urlresourcevalues/volumesupportsextendedsecurity)
as ACL support; that capability alone does not prove a particular socket has
no ACL, so both checks are required.

Subsequent macOS CI isolated a test-fixture error: setting an allocated
zero-entry ACL on the socket succeeded, while `acl_get_link_np` returned
`ENOENT` and the no-follow attribute query still reported stored extended
security (76 bytes). The production verifier correctly refused that ambiguous
state. A subsequent macOS 15 SDK build showed that the historical
`acl_delete_link_np` API is not declared there, so the fixture does not rely
on it. Instead, the target fixture asserts refusal, closes and unlinks its
exact owned socket, creates a new endpoint, then requires absent-ACL
acceptance and permissive-mode refusal on that new endpoint. The new socket
is not treated as the old inode. Target execution still requires CI proof;
no runtime policy was relaxed.

The Darwin client connect path treats both immediate `connect()` success and
`EINPROGRESS` as pending transport states. The dedicated reactor enables write
readiness, checks `SO_ERROR` only after a writable/EOF event, and starts the
existing peer and birth verification only after successful completion. This
uniform path gives the target fixture a deterministic pending-to-ready witness.
The original admission deadline covers the wait; cancellation and expiry use
the existing connection retirement path.
Control workers do not poll or block for connect completion. The Darwin target
fixture exercises a real local connect, the pending readiness path for every
successful syscall result, and a failed pending descriptor. Hosted macOS CI is
still required to verify target execution; the fixture does not force a real
`EINPROGRESS` result from the kernel.

The macOS admission-expiry control failed intermittently after the socket
fixture passed. At exact head `73d164b`, push job `146222992214` recorded one
unpublished connection at 138 ms, two queued completions at 143/157 ms, and
authentication credit release at 163 ms. After the held delivery was released,
both accept and connect rejected with `timeout`. Another macOS job on the same
head passed the control in 441 ms. The fixture's 150-ms client deadline could
expire before its required two-connection positive witness under target load;
the observed trace does not establish a production admission defect. The
control now uses a 1000-ms client deadline and, only after observing both
unpublished connections, holds delivery for 1100 ms to test expiry. All native
runtime limits and production deadlines remain unchanged. Both macOS jobs at
source `15c1e57` passed this revised control.

At the same source, both hosted macOS and Windows native primitive jobs and
both Linux release-check jobs passed. Ubuntu native primitives passed in the
PR job, but the push job failed in the unchanged N03 concurrent fresh-profile
test: one child exhausted 100 busy/conflict attempts. Its cause is unknown;
same-head success is not a diagnosis. The exact jobs and remaining platform
gates are recorded in [QA round 2](qa-2.md). Independent correctness and
security reviews approved the scoped pending-connect source fix; neither
approval establishes complete N04 qualification.

The latest ordered local build and typecheck passed, followed by protocol
53/53, hub 304/304 and agentd 359/359. CLI then stopped at 407/416, with
nine unchanged Claude hook activity-cwd cases failing at SessionStart.
Bounded traces showed `ipc.hello` timeouts while two registry commits in one
fixture took about 143 and 234 ms. Other failed cases showed the same
category. Later packages did not run. These observations do not establish a
general storage cause or an N04 regression; the private
`n04-15c1e57-local-test.log` preserves the failure. No production deadline
was increased and no local native crash or sanitizer diagnostic was rerun.

The next target fixtures were initially omitted by the explicit native CI
workflow even though `test:target` named them. The workflow now invokes them
directly. At source `8439f0e`, all three raw-server missing/invalid/delayed
READY cases passed in both hosted macOS and Windows push/PR jobs, as recorded
in [QA round 3](qa-3.md). This covers the native client's prelude rejection
after a verified raw server has received its confirmation; it does not prove
second-account or vendor conversation authority.

At source `60bbbc7`, both idle-terminal child scenarios completed on Mac and
Windows but the parent wrapper failed 0/2 because it expected the wrong
output label. That failure is retained in [QA round 4](qa-4.md). The corrected
parent matcher at `319e08f` passed both idle profile-revocation and empty-EOF
target scenarios in all four hosted Mac/Windows jobs. The source did not
change production timers or transport behavior. Its ordered local build and
typecheck passed at `39cc538`, then protocol 53/53, hub 304/304, agentd
359/359 and CLI 414/416; two unchanged Claude SessionStart cases timed out
in `ipc.hello`. Later packages and local `release:check` did not run.

A later documentation-only PR head `77e51e8` failed two hosted jobs in
unchanged paths. macOS native profile initialization threw `io-unavailable`
at its first descriptor read in one of six concurrent children. Linux release
checks stopped at CLI 414/416: one Stop `hook.ack` IPC timeout and one Claude
SessionStart `ipc.hello` timeout. The bounded hello trace contained two
registry commits of about 241 and 109 ms in the failed SessionStart case;
that exceeds the 90-ms hello budget, but the reason for the commit delays
remains unknown. The macOS failure is distinct from the earlier Ubuntu
busy/conflict exhaustion. A test-addon-only fixed phase label for
`readDescriptor` was added to narrow any recurrence; it does not change
production errors or behavior. See [N03 contention diagnostics](n03-contention-diagnostics.md).

The next target run with that diagnostic passed the N03 profile suite in one
macOS job but stopped in the unchanged native `roundtrip` child after its
10-second process deadline. The original parent assertion did not retain the
child's bounded progress markers. A test-only failure message now reports
which fixed `PASS` milestones were reached, without printing fixture paths,
payloads or credentials; it does not change the process deadline or native
behavior. The cause of this roundtrip timeout remains unknown.

The first queued-byte/credit target job at `0974a97` passed on both Windows
lanes and one macOS lane. The other macOS lane failed before its attack path:
immediately after both pair promises resolved, one authentication data credit
was still held. Source inspection shows the reactor releases that credit on
its next published connection pass, which need not precede JS promise
settlement. The fixture now waits for a bounded, explicitly zero baseline
(`dataCredits`, `authentication`, `completed`) before sending its payload,
retaining the zero assertion and all later positive witnesses. No production
credit rule or deadline changed. Target rerun remains required.

At `6419eea`, all four hosted Mac/Windows jobs ran the corrected queued
fixture (1/1), raw-server READY cases (3/3) and idle-terminal cases (2/2),
with explicit target job evidence in [QA round 5](qa-5.md). This confirms one
queued invalidation path; broader saturation and permanently paused consumer
controls remain open. A new target fixture sends valid READY with application
bytes in one raw-server write. Its first review found that a single write
alone could pass even if the OS split the bytes across native reads. The
revision requires a test-addon-only positive count of bytes captured in the
client's READY read-ahead buffer and exact application-byte delivery. Hosted
target execution at `96dab76` passed 4/4 READY cases in macOS PR and both
Windows jobs. The macOS push job failed earlier in unchanged N03 concurrent
profile initialization (`readDescriptor`/`acquire`/`io-unavailable`), so it did
not run this case. See [QA round 6](qa-6.md). A split READY read could make
this positive test fail without proving a production defect. No production
addon behavior changed; the N03 failure's cause remains unknown.
The existing `readDescriptor phase=acquire` label covers initial and
post-lock directory revalidation, opening the writer lock, private-file
validation and acquiring the OS lock. A separately reviewed, test-addon-only
diagnostic now records a bounded subphase number and numeric errno at the
actual `io-unavailable` rejection, with no path or payload. The errno may be
stale for composite operations; the change provides evidence for a future
recurrence, not a fix or diagnosis of the historical failure.
At `67795c5`, all ten hosted push/PR jobs succeeded; each Mac/Windows job
explicitly ran READY 4/4, idle terminal 2/2 and queued terminal 1/1 with no
target skip. [QA round 7](qa-7.md) retains the previous failed Mac N03 job
and local workspace/release gates. A green same-head run does not establish
the cause of those failures or complete N04 qualification.

At the new READY read-ahead candidate, the ordered local workspace gate
passed build, typecheck and 1,132 tests (protocol 53, hub 304, agentd 359,
CLI 416). A subsequent `pnpm release:check` passed its frozen install,
audit, catalog checks, build, typecheck, protocol 53 and hub 304, then stopped
at agentd 358/359: the unchanged legacy-context restart/board-history test
exceeded its 5-second limit (reported 6,475 ms). CLI, script, packaging and
exported E2E stages did not run in that release gate. The earlier green
workspace run does not explain this failure. No timeout was changed and no
blind rerun was made.

After the test-only N03 acquire subphase diagnostic, ordered local build and
typecheck passed again, but the workspace test gate stopped at hub 301/304:
three unchanged schema migration/backup cases exceeded their five-second
limits (reported 6,628, 6,976 and 5,968 ms). Protocol passed 53/53;
agentd and CLI were not reached in this run. This does not establish an N04
regression or explain the preceding local agentd timeout. No deadline or
durability setting was changed, and no blind local rerun followed.

## Checklist and remaining gates

- [x] Dormant source layers and integration authored; production remains unchanged.
- [x] Linux native/control build and initial facade/profile/process corpus observed.
- [x] Final integrated native build/typecheck/test baseline: 98 pass, 1 Windows-only
  skip, 0 fail on Linux; source frozen for independent review afterward.
- [x] Independent correctness/security review of the latest scoped source and
  QA round 2 completed. QA verdict remains changes/incomplete.
- [x] Ordered workspace build → typecheck → test → release:check at initial frozen
  head cb58a84; the revision requires its own final gates.
- [x] Actual Windows x64/macOS ARM64 SDK compilation and existing native
  Node-API-to-OS fixtures passed at source `15c1e57`; this is not complete
  target or vendor qualification.
- [x] Raw-server client READY rejection and idle profile/empty-EOF terminal
  target fixtures passed in both Mac/Windows hosted lanes; see QA rounds 3–4.
- [ ] Complete remaining fixture coverage: common 256/64/byte/ring partitions and
  credit recovery; prelude malformed/fragmented/coalesced/silent-peer controls;
  delayed-JS receive/EOF ordering and revocation; target PID replacement/denial;
  Darwin occupied/path-substitution/long-path/foreign-inode/SCM_RIGHTS controls;
  Windows second-account/remote-denial and common retained-first saturation races.
  The Windows standalone fixture covers several backend bounds and races, but it
  does not substitute for common-layer or full Node-API integration controls.
- [ ] Actual IPC fixture execution under target memory diagnostics. Merely linking
  IPC into the old foundation suite is not an N04 memory-coverage claim.

Existing second-account, actual vendor, day-long, physical-subnet and reboot gates
remain open. N04 remains incomplete while required common controls and authored target fixtures
are outstanding. Actual target execution is tracked separately under parent N17/N18;
no target qualification is claimed here.
