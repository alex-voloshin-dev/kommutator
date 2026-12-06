---
type: qa
feature: native-private-ipc
target: 319e08f10d0fa1b6eab048b1a2dd979f9dd5b2a6
iteration: 4
verdict: changes
date: 2026-12-06
---

# N04 idle terminal target QA addendum

This read-only audit updates [QA round 3](qa-3.md). The target is the exact
draft PR #69 head `319e08f`. No native, sanitizer or crash test was run on
the local Linux host. `tests_added: none` in this QA round.

## Failed gate retained

At `60bbbc7`, both macOS and Windows push and PR jobs explicitly ran
`ipc-idle-terminal.test.mjs` and each reported **0/2 passed**. The parent
expected `PASS idle-profile-terminal pair open...` and
`PASS idle-eof-terminal pair open...`, whereas the child printed
`PASS idle-profile pair open...` and `PASS idle-eof pair open...`.
Their failure logs captured both child terminal/admission markers and
`PASS final-close`; the child exited 0. This was a parent marker mismatch,
not an observed failure of the native terminal behavior. The correction in
`319e08f` changes only the parent marker selection; it retains child
assertions, exit checks, deadlines and production code.

## Exact-head hosted results

The PR rollup at `319e08f` has ten successful jobs: macOS, Windows and
Ubuntu native, Linux release and secret checks for both push and PR. Each
Mac/Windows job log explicitly shows the idle terminal step and the two
named test passes, with **2 passed, 0 failed, 0 skipped**:

| Target | Push | PR |
| --- | --- | --- |
| macOS 15 arm64 | [Job 146233438311](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47697409203/job/146233438311) | [Job 146233413833](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47697401567/job/146233413833) |
| Windows 2022 x64 | [Job 146233437935](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47697409203/job/146233437935) | [Job 146233413462](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47697401567/job/146233413462) |

The parent test runs a child with the ordinary target addon and requires
normal exit plus three output markers: pair open without a pending read,
terminal/admission fence, and final close. Those markers are child output
captured by the parent, rather than individually printed by successful TAP
cases. The child source supplies the positive assertions: profile close
settles client/server/listener, closes request admission, rejects read/write
and does not deliver stale idle callbacks; peer EOF notifies once without
a pre-existing read, rejects new admission/write, drains an empty stream
and settles terminal close. The tests therefore cover these two ordinary
target paths, not every resource-pressure or replacement path.

## Verdict and remaining gates

**Changes / incomplete.** Idle profile-revocation and empty-stream EOF
target behavior now has positive process witnesses on Mac and Windows.
Still open are backpressured EOF/credit recovery and invalidation under
queued work, PID exit/replacement at verification boundaries, second OS
principal and Windows remote denial, target native-memory/teardown
diagnostics, real vendor sessions and the unresolved local CLI
`SessionStart`/`ipc.hello` timeouts recorded in [QA round 3](qa-3.md).
This dormant transport evidence does not establish production readiness,
day-long delivery or native idle wake.
