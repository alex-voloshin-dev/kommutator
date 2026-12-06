---
type: qa
feature: native-private-ipc
target: 67795c5070456fedbd68580276834f8f678d3e13
iteration: 7
verdict: changes
date: 2026-12-06
---

# N04 acquire diagnostics and target QA addendum

This read-only source and hosted-log audit updates [QA round 6](qa-6.md)
for exact draft PR #69 head `67795c5`. No native, sanitizer or crash
diagnostic was run on the local Linux host. `tests_added: none` in this
QA round.

## Hosted target evidence

The exact-head PR check rollup contains ten successful push/PR jobs: macOS,
Windows and Ubuntu native primitives, Linux release and secret scans.
Each of the four macOS/Windows target logs explicitly invokes the three
target-only steps and reports **READY 4/4, idle terminal 2/2 and queued
terminal 1/1**, without skipped cases:

| Target | Push | PR |
| --- | --- | --- |
| macOS 15 arm64 | [Job 146246038173](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47701395431/job/146246038173) | [Job 146246019310](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47701389366/job/146246019310) |
| Windows 2022 x64 | [Job 146246037813](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47701395431/job/146246037813) | [Job 146246019234](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47701389366/job/146246019234) |

The READY cases include the positive test-addon witness for application
bytes captured with READY and delivered after admission. The queued case
requires a zero settled-credit baseline, then parent-asserted child
markers for reserved bytes/data credits, paused reactor, reaping and
final release. The idle cases require no-pending-read profile revocation
and empty-stream EOF terminal behavior. Successful TAP logs name each
case; child markers are captured and checked by parent tests rather than
printed individually. These passes qualify the named primitive paths,
not vendor conversation authority or the full N04 resource matrix.

## Retained failures and diagnostic limit

At `96dab76`, the macOS push job failed **before** the READY step in the
unchanged N03 concurrent fresh-profile test: `readDescriptor()` threw
`io-unavailable` at the coarse `acquire` phase. The macOS PR passed that
test and READY 4/4. The new test-addon-only diagnostic labels the acquire
subphase 1–5 and records numeric `errno` only when that rejection recurs.
It does not explain the earlier failure retroactively. Its source cap is
eight lines **per thread** (`thread_local` counter), not a strict
process-wide cap; the present N03 child uses one JS call thread. The
reported `errno` can be stale for a composite operation. No production
lock, retry or error mapping changed.

The ordered local workspace gate at the READY read-ahead candidate
previously passed build, typecheck and 1,132 tests. Its later
`pnpm release:check` passed frozen install, audit, catalog, build,
typecheck, protocol 53 and hub 304, then failed agentd **358/359**:
the unchanged legacy-context restart/board-history test exceeded its
5-second limit, reporting 6,475 ms. CLI, scripts, packaging and exported
E2E did not run in that release gate. After the N03 diagnostic change,
another ordered local build and typecheck passed, but workspace tests
stopped at hub **301/304**: three unchanged schema migration/backup
cases exceeded their 5-second limits, reporting 6,628, 6,976 and
5,968 ms. Protocol passed 53/53; agentd and CLI did not run in that
workspace gate. Hosted successes do not establish the cause of either
local failure. Their separate records are in
[the implementation report](implementation.md) and [results](../../../spikes/RESULTS.md).

## Verdict and remaining gates

**Changes / incomplete.** This head clears the named hosted primitive
checks but does not resolve historical N03 read/roundtrip or local IPC
and test-timeout failures. N04 still requires broader common-layer
saturation and permanently paused-consumer recovery, PID replacement
at verification boundaries, second OS principal and Windows remote
denial, target native-memory and teardown diagnostics, and real vendor
sessions. The candidate remains dormant; no production support,
day-long delivery or native idle wake claim follows from these checks.
