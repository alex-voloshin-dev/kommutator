---
type: qa
feature: native-private-ipc
target: 15c1e57d4d1e4de7fe4b874951d0f0cd7808c247
iteration: 2
verdict: changes
date: 2026-12-06
---

# N04 native private IPC: QA round 2

## Scope and verdict

This is a source, fixture and recorded-results audit of the dormant N04 candidate at
`15c1e57`. No production transport, vendor session or installed client was exercised
by this QA round. Native, sanitizer and crash diagnostics were intentionally not run
on the local Linux host after an earlier diagnostic triggered a system safety warning.

**Changes / incomplete.** Target CI now demonstrates successful macOS and Windows
compilation and native fixture execution, including the unified connect path and the
corrected admission-expiry fixture on macOS. It does not satisfy the remaining N04
security, lifecycle and native-memory gates in the [design](tech-design.md). The
Ubuntu native push failure also needs diagnosis; its same-head PR success does not
explain the failure. This verdict does not block continued isolated implementation,
but it does not authorize a production support or release-readiness claim.

## Recorded results

The [draft PR #69](https://github.com/alex-voloshin-dev/kommutator/pull/69) check
rollup was read at the exact target head above. "Push" and "PR" refer to distinct
hosted jobs at that same source revision.

| Gate | Push | PR | Interpretation |
| --- | --- | --- | --- |
| macOS 15 arm64 primitives | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694552741/job/146224451108) | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694547374/job/146224434491) | Darwin ACL fixture, unified connect and admission-expiry completed. |
| Windows 2022 x64 primitives | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694552741/job/146224451231) | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694547374/job/146224434440) | Native target fixture passed on one Windows principal. |
| Ubuntu 24.04 x64 primitives | [Failed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694552741/job/146224451211) | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694547374/job/146224434276) | Push failed in unchanged N03 `concurrent fresh callers reuse exactly one descriptor and host`; 28/29 passed. The `initialize` child exhausted 100 busy/conflict attempts and reported `initialization contention did not settle`. The cause is unknown. |
| Linux x64 release checks | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694552744/job/146224451290) | [Passed](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47694547385/job/146224434014) | Existing release checks passed; this is not native target or vendor qualification. |

Earlier ordered local gates remain part of the record. At `73d164b`, build and
typecheck passed, then protocol 53/53, hub 304/304 and agentd 359/359 passed; CLI
stopped at 414/416. The unchanged operation-timeout case recorded a `whoami`
`ipc.hello` timeout after 159.126 ms, while its hub `session.upsert` response took
2.656 ms. The unchanged process-reliability case failed parsing incomplete JSON
output. Later packages did not run. At `f7dae4c`, the earlier hub suite stopped at
302/304 on two unchanged 5-second test timeouts; later packages did not run. Hosted
success does not establish the cause of these local failures or justify changing
budgets. The private logs are `n04-73d164b-local-test.log`,
`n04-f7dae4c-local-test.log` and `n04-ubuntu-ci-15c1e57.log` in the maintainer's
December native-client evidence directory.

## Admission-expiry fixture correction

The first diagnostic macOS run at `73d164b` observed unpublished count 1 at
138 ms, completions at 143 and 157 ms, and authentication count dropping at
163 ms. Releasing the test delivery hold later produced timeout rejections for
both accept and connect; the accept budget expired near 2 seconds. Another
same-head macOS run passed the case in 441 ms. The original 150 ms *test connect*
deadline raced the legitimate target handshake. The scoped test change uses a
1,000 ms connect deadline and holds for 1,100 ms after the positive unpublished
witness. It keeps the production timers, negative assertion and bounded failure
diagnostics unchanged. Both macOS jobs at `15c1e57` passed that corrected test.
This fixes a fixture timing error, not a production availability defect.

## Remaining gates, ordered by risk

1. **Authority and malicious peer:** exercise missing, delayed and invalid READY
   against the native *client*, with a raw server peer and positive attack-path
   witnesses. Current malformed-prelude children primarily attack the server from
   raw clients. Run a second Windows standard-user principal and remote-client
   denial case; a single local SID cannot prove the intended access boundary.
2. **Process replacement and revocation:** exercise peer PID exit/replacement at
   each verification boundary after confirmation, plus idle and backpressured
   EOF/invalidation with no pending read. Assert terminal notification, no stale
   callback or new admission, and credits retained until actual reaping.
3. **Native memory and teardown:** run the N04 target fixtures under target native
   memory diagnostics, including pressure, cancellation and late completions.
   Merely linking IPC sources into an N02-only suite is insufficient. Do this on
   appropriate hosted or isolated target machines, not the current Linux host.
4. **End-to-end authority:** N04 is transport only. Real Claude/Codex vendor
   sessions, conversation binding, grants, shared-source admission, delivery and
   idle behavior remain integration gates for later plan tasks. Target primitive
   success cannot substitute for those checks.
5. **Unexplained gate failures:** capture bounded N03 contention state on any
   repeat of the Ubuntu failure, and preserve method/phase/output evidence for
   the local CLI failures. Do not label either as fixed from a passing retry.

The next smallest behavior additions are a raw-server invalid/missing READY child
and an idle-invalidation/EOF child with explicit positive witnesses. Run them in
hosted target CI with the existing bounded child-process harness. The second-user,
remote and native-memory gates require a separate target environment and cannot
be inferred from those two additions. The [implementation](implementation.md)
still labels this candidate dormant; the
[desktop-platform plan](../desktop-platform-clients/plan.md) allocates subsequent
integration and target-acceptance tasks.
