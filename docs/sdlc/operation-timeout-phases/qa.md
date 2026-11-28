# Operation timeout diagnostics QA

## Tests added

- A pending hub dispatch is captured before cleanup; completing its response during cleanup does not mutate the saved snapshot.
- A cleanup-only failure preserves the original exception and emits no invented request-failure report.

Existing tests cover bounded/redacted metadata, expected rejection silence, undefined rejection, reporter failure, original body error plus cleanup error, and real IPC send/ack reconciliation without resubmission.

## Validation

Node 26.13.0 / pnpm 12.18.0, isolated worktree; ordered workspace build and typecheck passed. CLI suite: **44 files, 368 tests passed**, including both original operation-timeout fixtures and the added QA tests. No test was weakened, skipped or removed. `git diff --check` passed.

The intended focused command included `--` before filenames; Vitest interpreted that invocation as the whole CLI suite. The actual broader run above is reported, not a focused-test claim. Logs: `/tmp/kom-timeout-qa-build.log`, `/tmp/kom-timeout-qa-types.log`, `/tmp/kom-timeout-qa-focused.log`.

## Limits

No production code was changed during QA. Client budgets remain 100/500 ms, retries remain zero. Full integrated workspace and packaging gates are not performed by this QA task. This green run does not explain the earlier integrated generic IPC timeout. No live services, queues or registrations were modified.
