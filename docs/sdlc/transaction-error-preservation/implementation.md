# Hub transaction error preservation and pending-delivery guard

Implemented against `09f086b` in the isolated `fix/transaction-error-preservation`
worktree. This addresses the specific unproved risk identified in the
[storage isolation brief](../hub-storage-isolation/research-brief.md); it does not
attribute historical availability failures to this mechanism.

## Observations and change

The baseline regression uses real in-memory SQLite. A duplicate
`INSERT OR ROLLBACK` raises a unique-constraint error and automatically rolls back
the transaction. The helper's subsequent `ROLLBACK` raises
`cannot rollback - no transaction is active`, masking the constraint error.
This was observed before changing `context.ts`.

The helper now throws an `AggregateError` only when rollback also fails. Its
`errors` array retains the primary and rollback failures in that order, and
`cause` retains the primary value. Successful rollback still rethrows the original
value unchanged. BEGIN remains outside the catch; a failed BEGIN does not roll
back another transaction. Neither success nor rollback failure triggers a retry.

The existing RPC dispatcher exposes only top-level `RpcFault` messages and codes.
An aggregate remains an unexpected error, reported through the existing local
error callback and returned remotely as `-32603`, `internal error`. No cause,
SQL, payload or rollback message is added to a response. In particular, a primary
`RpcFault` is not promoted out of the aggregate: rollback failure cannot prove
non-commit. The existing default local reporter can print error details; this
change preserves diagnostic objects rather than adding a new logging channel.

## Validation

Toolchain: Node 26.13.0, bundled SQLite 3.54.0 (queried directly), and pnpm 12.18.0. Installed with
`pnpm install --frozen-lockfile` in the dedicated worktree. Stack detection selected
the root JavaScript profile; hub TypeScript configuration and the TypeScript
skill were also inspected.

- Baseline `pnpm -r build`: passed.
- Baseline `pnpm --filter @kommutator/hub test -- test/transaction.test.ts`:
  this invocation ran the entire hub suite, with 3 expected preservation
  failures and 215 passes. The real SQLite constraint error was replaced by the
  failed rollback error. Two additional injected post-commit cases failed the
  same preservation assertion.
- After the fix, `pnpm -r build` then `pnpm -r typecheck`: passed.
- `pnpm --filter @kommutator/hub exec vitest run test/transaction.test.ts
  test/rpc-errors.test.ts test/invariants.test.ts`: 54 tests passed in 3 files.

The 9 transaction tests cover successful commit, original Error/RpcFault/undefined
preservation after rollback, real SQLite automatic rollback, failed BEGIN with
an intact outer transaction, real deferred-foreign-key COMMIT failure, and two
explicitly injected failures after a real COMMIT. The latter prove redacted RPC
responses with preserved diagnostic errors even when data actually committed;
they are synthetic boundary tests, not claims about a native SQLite failure mode.

Private logs are retained under
`~/.local/state/kommutator-investigations/nov29-transaction-errors/`:
`baseline-build.log`, `baseline-regression.log`, `build.log`, `typecheck.log`,
and `targeted-tests.log`.

## Additional pending-delivery work

A later release-gate timeout in the unchanged real-socket backlog test prompted
bounded test diagnostics before its existing timeout throw: pending count, elapsed
wait, connection epoch/state, outbox depth and existing error counts. No identifiers,
message bodies or raw errors are emitted. The 5-second backlog deadline, 10-second
test deadline and existing assertions are unchanged. A single focused run passed;
that does not establish the cause of the earlier failure.

Inspection then identified avoidable work in `performDelivery`: an owner missing
PID or saved process birth still fetched pending bodies and hub inbox headers,
although the later authority check could never accept it. The helper now returns
before that traversal when either fact is missing. The fresh birth probe and exact
owner/generation checks after awaited hub I/O remain unchanged. There is no
capability-based shortcut: adapter policy and delivery outcomes remain authoritative.
This is an early check of an existing necessary condition, not new recovery authority.

Four behavior tests use the existing real hub/SQLite conformance fixture and manual
clock. Missing PID, missing birth and both missing must issue no `inbox.list`, make
no native attempt, preserve local pending work/cursor/last-wake and leave the hub
delivery unread. A verified-owner control still traverses the inbox and attempts
native delivery. Its `written` outcome advances the local acted cursor while the
hub delivery remains unread; local acted state is not a read receipt.

Before the production guard, the corrected baseline recorded three failures on
the unexpected inbox requests and one passing verified-owner control. The first
test draft incorrectly expected the verified owner's acted cursor to stay zero;
inspection of `registry.acted` corrected that assertion to one before the second
baseline. Both runs are retained, rather than treating the first as four product
regressions. After the guard, `pnpm --filter @kommutator/agentd exec vitest run
test/daemon-core.test.ts test/resync-transport.test.ts` passed all 136 tests.
Private logs in the same directory are `resync-diagnostic-prep.log`,
`owner-guard-baseline.log`, `owner-guard-baseline-corrected.log` and
`owner-guard-focused.log`. No broad build or full gate ran during this follow-up;
the coordinator owns the ordered final qualification.

These observations confirm avoidable inbox work for missing owner evidence. They
do not attribute the historical release-gate timeout or availability incidents to
that work, nor establish a general performance or stability guarantee.

## Assumptions and limits

The primary value may be any thrown JavaScript value, including `undefined`.
The aggregate preserves it without mutation or stringification. Error shape is
internal; no protocol/schema or recovery contract changes are introduced.
No timeout, durability, queue, receipt, replay, database-schema or notification
behavior changes are intended.

Full ordered workspace tests, independent review/QA and packaging remain for the
coordinator. No commit, publication, installed plugin change, service action or
live vendor claim was made. Existing day-long, subnet, reboot and historical
availability gates remain open.
