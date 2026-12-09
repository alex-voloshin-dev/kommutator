---
type: qa
feature: native-private-ipc
target: 96dab76a59e35a6f8ddf26aafb66fdd15c38751b
iteration: 6
verdict: changes
date: 2026-12-06
---

# N04 READY read-ahead target QA addendum

This read-only source and hosted-log audit updates [QA round 5](qa-5.md)
for exact draft PR #69 head `96dab76`. No local native, sanitizer or
crash diagnostic was run. `tests_added: none` in this QA round.

## Target outcomes

The new positive case `ready-with-data` uses a raw target server that
submits a valid READY frame together with application bytes `[17, 23]`.
The native client must capture one or two read-ahead bytes in the *same
native read as READY*, admit the stream only after READY, and return the
two application bytes in order. The parent test requires normal child
exit and three child `PASS` markers. The child also verifies raw client
hello and confirmation and the coalesced submission marker. The
read-ahead counter is a test-addon witness, not a production metric.
Successful TAP output prints the named case, while the child markers
are captured and asserted by the parent.

| Target | Push | PR | READY step |
| --- | --- | --- | --- |
| macOS 15 arm64 | [Failed before READY](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47700564525/job/146243421201) | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47700559064/job/146243404389) | PR explicitly ran all four cases, 4/4 passed, 0 skipped. Push did not reach this step. |
| Windows 2022 x64 | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47700564525/job/146243420943) | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47700559064/job/146243404500) | Both explicitly ran all four cases, 4/4 passed, 0 skipped. |

The three older missing/invalid/delayed READY cases remain in the same
four-case step and passed wherever the step ran. Linux release, Ubuntu
native and secret push/PR jobs were successful at this exact head. A
green target PR and two green Windows jobs demonstrate the new path on
those runs; they do not turn the failed Mac push into a passing gate.

## Retained Mac push failure

The Mac push stopped in the unchanged N03 `concurrent fresh callers reuse
exactly one descriptor and host` profile test: 27/28 passed. One child
reported `n03-read-descriptor phase=acquire`; `readDescriptor()` threw
`io-unavailable` on its first descriptor read. The error occurred before
the READY, idle or queued target steps and has no established cause.
It differs from the earlier Ubuntu busy/conflict exhaustion. The Mac PR
profile suite passed, which does not explain the push failure. The
earlier unchanged Mac `roundtrip` 10-second timeout and local CLI
`ipc.hello` failures remain open as recorded in
[QA round 3](qa-3.md) and [QA round 5](qa-5.md).

## Verdict and remaining gates

**Changes / incomplete.** The positive coalesced READY/application-byte
path has a target witness in Mac PR and both Windows jobs; this exact
head also has a failed Mac push gate. N04 still needs the remaining
common saturation/credit and paused-consumer cases, PID exit/replacement
at verification boundaries, second OS principal and Windows remote
denial, target native-memory and teardown diagnostics, and real vendor
sessions. The dormant transport evidence does not establish production
support, day-long delivery or native idle wake.
