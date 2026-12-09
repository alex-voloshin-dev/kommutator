# N10 independent QA

Reviewed the approved shared-source design, round-two implementation delta from `88d2527`,
registration/replay tests, migration fixtures and ordinary-only cleanup behavior. QA uses
the existing worktree build with pinned Node 26.13.0; no production services or data were
accessed. No implementation changes were made.

## Added behavior coverage

- One mixed-recipient test sends to an ordinary and a shared session on the same host
  after shared capability removal. Ordinary live notification continues, shared delivery
  remains durably unread, and renegotiation/resync recovers it. Neither notification nor
  resync marks read. Reading as the shared owner changes only that recipient's receipt;
  replay returns the same message with current receipts and creates no extra notification
  or delivery.
- Expanded cleanup corruption coverage with a nonexistent recipient in a disposable
  database. Both preview and apply reject the foreign-key violation before backup or
  mutation, preserving the full database snapshot. Foreign keys are disabled only while
  constructing this intentionally corrupted fixture, then re-enabled.

## Observed results

- Focused hub suite: `shared-source`, `shared-migration`, `resync-migration`, `transport`
  and `dashboard`: **62/62 passed**, five files, 1.90 seconds reported.
- `pnpm --filter @kommutator/hub typecheck`: passed.
- `node --test scripts/test-data-cleanup.test.mjs`: **17/17 passed**, zero skipped,
  2180.4553 ms reported.
- `git diff --check`: passed.

The initial new QA test run was 27 passed / one failed: its expected send-replay response
incorrectly assumed original unread receipts after an explicit read. Existing behavior
returns current receipts for the same message; the assertion now checks this exactly.
The first cleanup run was 16 passed / one failed because the synthetic corruption was
blocked by SQLite during fixture setup. After constructing corruption explicitly, a
second run was also 16/1: cleanup correctly rejected at the earlier foreign-key integrity
gate rather than the expected later provenance gate. The final assertion requires that
specific integrity refusal; snapshot preservation and absence of backup remain checked.
These were QA fixture/expectation corrections, not production fixes.

## Limits and preserved failures

No additional implementation defect was found in this pass. The engineer's earlier
three unexplained local CLI IPC failures remain unexplained; subsequent green runs do
not establish their cause. The hosted first-round cleanup schema guard and duplicate
schema-5 fixture column regression remain recorded in `implementation.md` and its logs.

The engineer reported ordered 1,123 workspace tests and 166 script tests passing before
this QA increment; QA did not rerun those broad gates or packaging. The added hub test
increases that candidate's workspace count by one. Exact-head hosted qualification is
still required. These synthetic checks do not prove real installed legacy-client/native
Desktop operation, native grant admission, day-long delivery, subnet denial or reboot
acceptance. No production cleanup, release or rollout was performed.

## Subsequent hosted failure and diagnostic qualification

Candidate 5014d21 had one green PR gate and one failed branch gate (47466088518). The
activity-worktree Stop setup failed with an ipc-hello timeout; cause remains unknown.
Bounded diagnostics were independently reviewed, corrected to share a monotonic origin,
and approved by QA. Targeted diagnostic/import tests passed 22/22; one authorized activity
run passed 16/16 with exact cold coverage. Passing runs emit no failure phase snapshots,
so no per-phase latency or historical cause can be inferred. Initial counter mismatch,
review correction, original CI failure and one-run metadata/output are retained outside
source as detailed in ../native-hello-phases/review.md. New integrated gates are separate
from these observations; native vendor, day-long, subnet and reboot limits remain open.

First integrated gate: build/typecheck passed; workspace tests failed with 1,126 passed and
6 activity-cwd failures. Five were actual SessionStart ipc-hello timeouts, and one was an
unverified PostToolUse acknowledgement with ipc-request timeout. None was an exact-coverage
assertion failure. Local registry commit-boundary spans dominate the five failed hello
traces; this is a measured location, not an established storage root cause. The first full
log and extracted phases are retained; no retry, packaging gate or push was performed.
N10 remains unqualified pending bounded investigation and final review.
