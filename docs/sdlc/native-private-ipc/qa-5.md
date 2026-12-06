---
type: qa
feature: native-private-ipc
target: 6419eea3bfd3bc0b1e994bd5dd582a548df400ab
iteration: 5
verdict: changes
date: 2026-12-06
---

# N04 queued terminal target QA addendum

This read-only source and hosted-log audit updates [QA round 4](qa-4.md)
for draft PR #69 at exact head `6419eea`. No native, sanitizer or crash
diagnostic was run on the local Linux host. `tests_added: none` in this
QA round.

## Retained failed evidence

At `0974a97`, the new `ipc-queued-terminal.test.mjs` workflow step ran in
all four Mac/Windows push and PR jobs. Windows push and PR and Mac push
passed 1/1. [Mac PR job 146238089339](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47698880751/job/146238089339)
failed 0/1 before the queued-byte witness: immediately after `pair()` the
child asserted `snapshotTest().dataCredits === 0`, but observed 1. The
child had not reached queued bytes, paused reactor or reaping; that failed
job did not qualify those paths. Same-head Mac push success does not
explain the differing initial credit.

The scoped test-only correction waits, within the existing bounded
`until` loop, for `dataCredits`, `authentication` and `completed` to reach
zero, records those three numeric values on failure, and retains the
explicit zero assertion before sending the test payload. Production code,
timeouts and the queued-terminal assertions are unchanged. The observed
failure is consistent with completion accounting still settling after
connect/accept promises, but it does not by itself prove that timing is
the sole cause.

Separately, a prior macOS target job at source `24274f6` exhausted the
unchanged native `roundtrip` child's 10-second process deadline. Its
original parent assertion did not retain bounded child milestones.
Subsequent source added milestone reporting on failure without changing
that deadline. Later roundtrip passes do not explain the timeout; see
[the implementation record](implementation.md).

## Exact-head target evidence

At `6419eea`, the PR rollup shows all ten push/PR native, Linux release
and secret jobs successful. Each Mac/Windows job log explicitly invokes
`ipc-queued-terminal.test.mjs` and reports the named case **1 passed,
0 failed, 0 skipped**. The same logs also show the three raw-server READY
and two idle-terminal cases passing on each target.

| Target | Push | PR |
| --- | --- | --- |
| macOS 15 arm64 | [Job 146240240305](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47699554872/job/146240240305) | [Job 146240223947](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47699549775/job/146240223947) |
| Windows 2022 x64 | [Job 146240239886](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47699554872/job/146240239886) | [Job 146240224234](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47699549775/job/146240224234) |

The parent test requires normal child exit and fixed `REACHED` markers for
queued unread bytes plus held completion/data credits, paused reactor,
native reaping before JS delivery, credit release after terminal reaping,
and final `PASS`. These markers are captured in child stdout and asserted
by the parent; successful TAP output prints only the named case result.
The child source positively checks that 1,024 queued bytes and data credits
exist before invalidation; no terminal or credit release happens while
the reactor is held; after it resumes, both peers are reaped, the pending
write rejects `profile-closed`, no stale readable/EOF callback fires, and
connection/registry/data/byte accounts return to zero after delivery.
This is one bounded queued-invalidation path, not full saturation or a
permanently stalled consumer guarantee.

## Verdict and open gates

**Changes / incomplete.** Queued-byte ownership through profile
invalidation has a positive target-process witness on Mac and Windows.
Still open are the broader 256/64/byte and silent-peer saturation cases,
permanently paused consumer deadline/credit recovery, PID replacement at
verification boundaries, second OS principal and Windows remote denial,
target native-memory diagnostics, and real vendor-session integration.
The historical Mac roundtrip timeout and local CLI `ipc.hello` failures
remain unexplained. The candidate remains dormant; these primitive tests
do not establish production support, day-long delivery or native idle wake.
