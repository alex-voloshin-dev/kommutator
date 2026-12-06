---
type: qa
feature: native-private-ipc
target: 8439f0e3ef6a018df021e2ba1b9ae80718f8e899
iteration: 3
verdict: changes
date: 2026-12-06
---

# N04 native private IPC: READY target qualification addendum

This addendum updates [QA round 2](qa-2.md) for the exact draft PR #69 head
`8439f0e`. It is a read-only source and hosted-log audit. No native, sanitizer
or crash diagnostic ran on the local Linux host, and no production client or
vendor session was exercised. `tests_added: none` in this QA round; the
candidate already contains the three raw-server READY cases.

## Verified target evidence

The previous green Mac/Windows jobs at `39cc538` did **not** invoke
`ipc-client-ready.test.mjs`: the workflow ended after `ipc-prelude.test.mjs`.
The new head adds an explicit target-only step. The PR check rollup at
`8439f0e` shows successful Mac, Windows, Ubuntu native, Linux release and
secret jobs for both push and PR. The Mac/Windows logs explicitly show the
new `node --test native/platform-foundation/test/ipc-client-ready.test.mjs`
step and the three named cases below with **3 passed, 0 failed, 0 skipped**
in each job:

| Target | Push | PR | Named outcomes |
| --- | --- | --- | --- |
| macOS 15 arm64 | [Job 146230859775](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47696593145/job/146230859775) | [Job 146230841986](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47696587653/job/146230841986) | `missing-ready`, `invalid-ready`, `delayed-ready` passed in both. |
| Windows 2022 x64 | [Job 146230860028](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47696593145/job/146230860028) | [Job 146230841647](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47696587653/job/146230841647) | The same three cases passed in both. |

The parent test starts the installed native addon as the client and a raw
target server as the peer. Its outer assertion requires child exit 0 and a
`PASS <mode> rejected after verified raw client confirmation` marker. The
child asserts that the client promise rejects without publishing a stream:
`peer-unverified` for invalid READY and `timeout` for missing/late READY.
It also requires the raw server to verify the client hello and confirmation,
then to record the withheld, invalid or late READY action. On Windows the
server helper must exit 0 and emit all corresponding stage markers. Those
stage markers are captured inside the child and are not printed individually
in successful CI logs; the named parent TAP passes and source assertions are
the available positive-witness evidence. The delayed case attempts READY
after the original client deadline; it does not claim that the client
received that late frame.

## Retained local failure

The ordered local gate at `39cc538` passed build and typecheck, then protocol
53/53, hub 304/304 and agentd 359/359. CLI stopped at 414/416: two unchanged
`claude-hook-activity-cwd.test.ts` cases observed a failed `SessionStart`
instead of the expected success. The bounded trace for one records a
`whoami` `ipc.hello` timeout after 92.852 ms; its hub `session.upsert`
responded in 0.657 ms, while daemon registration/flush work completed after
the client's remaining deadline. The second failed with the same observed
`SessionStart` outcome; the root cause of either is not established.
Subsequent workspace packages and `release:check` were not run in that local
gate. Hosted success does not explain or erase these failures. The private
source log is `n04-39cc538-test.log` in the maintainer's December native-client
evidence directory.

## Verdict and remaining gates

**Changes / incomplete.** The missing/invalid/delayed READY target gap is
closed at the level of four hosted jobs on two target OSes. N04 remains a
dormant transport candidate. Remaining gates include a second OS principal
and Windows remote denial, PID exit/replacement across verification
boundaries, idle/backpressured EOF and revocation, target native-memory and
teardown diagnostics, and real Claude/Codex vendor-session integration.
The historical local hook `ipc.hello` failures also remain unresolved.
Do not infer production readiness, day-long delivery or native idle wake
from this primitive target coverage.
