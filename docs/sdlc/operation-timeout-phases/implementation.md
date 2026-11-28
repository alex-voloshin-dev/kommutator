# Operation timeout fixture diagnostics

## Scope and evidence

On 2026-11-28 the integrated run reported 930 passing tests and one failure in the first `operation-timeout.test.ts` case. The original generic IPC timeout did not preserve whether connection, hello, whoami, submit, or status failed. The unchanged isolated control passed both tests. This does not establish the cause of the integrated failure or resolve issue #25.

## Implementation

The two existing process fixtures retain bounded in-memory dispatch/response/failure events. Client calls and fixture hub transport requests record a test-local ordinal, allowlisted method, monotonic time, elapsed time, and allowlisted existing `IpcError` phase/reason. Hub response is recorded after the intentional delayed transport acknowledgement, so a pending response remains distinguishable from a completed response.

Ordinals are explicitly test-local, not IPC wire IDs, operation UUIDs, or cross-lane correlation IDs. A client call that fails during implicit hello keeps its requested method and records `ipc-hello`. No production instrumentation or transport interception is introduced.

The last 64 events and discarded-event count are printed only for an unexpected fixture-body failure, before cleanup releases delayed replies or changes state. No parameters, message bodies, tokens, paths, result objects, arbitrary methods, or exception text enter this diagnostic snapshot. Reporter failure cannot replace the original exception. Existing `withCleanup` preserves the original body failure and a subsequent cleanup failure in order.

The original 100/500 ms client budgets, zero retries, intentional response delays, and no-resubmission assertions remain unchanged. Normal and expected-rejection runs do not print diagnostics. This adds evidence collection, not a runtime timeout fix. Setup failures before the fixture body and cleanup-only failures retain their existing reporting; no new timeout, retry, or cleanup behavior is introduced.

## Validation

- Unchanged isolated control: 2/2 passed (`/tmp/kom-timeout-baseline.log`).
- Initial candidate: ordered workspace build/typecheck, then 10/10 targeted tests passed.
- Final candidate: ordered workspace build/typecheck passed, then 11/11 targeted tests passed (`/tmp/kom-timeout-focused.log`). Full integrated qualification, independent review and QA remain maintainer gates.
- Tests cover pre-cleanup capture, error identity and cleanup aggregation, silent expected rejection, result preservation, bounded/redacted snapshots, reporting failure, and rejection with `undefined`.

Logs are private local evidence, not repository artifacts. Successful isolated checks do not explain or erase the original failure.
