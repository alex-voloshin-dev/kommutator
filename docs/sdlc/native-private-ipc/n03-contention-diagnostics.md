---
type: investigation
feature: native-private-ipc
status: evidence-pending
date: 2026-12-06
---

# N03 profile initialization contention during N04 target CI

At N04 source `15c1e57`, Ubuntu native push job `146224451211` failed the
unchanged `concurrent fresh callers reuse exactly one descriptor and host`
test. One of six child processes exhausted 100 `busy` or `conflict` results,
each followed by a 5 ms delay. The same-head PR job passed. The failing log
does not retain the distribution of outcomes or call durations, so it does not
establish whether descriptor publication, file-lock contention, filesystem
latency or scheduling caused this instance.

The scoped test-only diagnostic adds a monotonic elapsed duration, maximum
`openVerified` call duration, and separate `busy`/`conflict` counts to the
exhaustion error. It does not alter attempts, delay, production initialization,
filesystem access, retry policy or a successful result. A later target failure
can distinguish repeated lock contention from repeated publication conflicts
and a slow individual call. A passing run alone will not explain the old failure.

No local native dynamic or memory diagnostic was run for this change. Syntax
and whitespace checks cover only the new test code; target CI is still needed.

## Separate macOS read failure

At later docs-only PR head `77e51e8`, macOS native job `146234819231`
failed the same test after 169 ms. A child threw `io-unavailable` on its first
`directory.readDescriptor()` call. This differs from the earlier Ubuntu
exhaustion and cannot be diagnosed from `busy`/`conflict` counts. The native
reader can emit that error while acquiring its writer lease, reading the
descriptor or closing the lease. A `result` phase label is retained for
completeness, but current result mapping does not emit `io-unavailable`.
The existing stack does not identify which phase failed; it cannot establish
a lock, filesystem or close error as the cause.

The test addon now writes only a fixed `readDescriptor` phase label when that
specific error occurs. Production addon behavior and the public error code
remain unchanged. The label does not expose paths, descriptor bytes or OS
error strings. A later failing target run can narrow the location before any
runtime correction is considered. No timeout or retry limit was widened.
