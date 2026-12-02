# Hook feedback diagnostic preservation

## Scope and assumptions

The maintainer request is the plan: preserve future failure evidence for the unresolved
activity-cwd CI failures under #25/#19, and clarify hook wake/observation semantics.
Reported CI run 46877417820 attempt 1 had two output-written-ack-unverified failures and
one failed SessionStart; ordinary assertion output and fixture teardown did not retain
complete phase/reason evidence. This change does not establish their historical cause.

No production timeout, retry, identity, receipt, schema or version changes are introduced.
The 90 ms hook IPC budget, 140 ms entrypoint deadline and 300 ms process-test limit remain.
No plugin assets need an update for this scope. Live day-long, subnet, reboot and remote
vendor acceptance gates remain open.

## Implementation

Every activity-cwd test body, including table-driven cases and SessionStart fixture setup,
uses a failure wrapper before teardown. It captures the existing bounded RPC trace and
validated local hook observations before deleting the fixture home. The original exception
is rethrown; the existing withCleanup helper preserves body and cleanup failures in order.
Observation lookup or reporting failure cannot mask the primary failure.

Client and hub calls record test-local ordinals, allowlisted methods, dispatch/response/
failure categories, monotonic timestamps and elapsed times. Existing IPC phase/reason
metadata is allowlisted. Compatibility, poll, acknowledgement and inbox methods join the
existing static method allowlist. Direct client wrapping introduces no spy argument/result
buffer. The trace retains 64 events plus its dropped count; observation storage contributes
at most 64 validated records. RPC evidence is frozen before asynchronous observation reads.
Observation fields are only event, outcome, timestamp and optional phase/reason; root hashes,
root IDs, paths, parameters, result bodies and raw errors never enter this report.
Expected rejection and successful test bodies remain silent. Existing behavioral assertions
are unchanged.

The inbox description explains that a header wake flag records the hub decision, not an
idle turn or delivery acknowledgement. OPERATIONS maps observation outcomes to actual
handler behavior and distinguishes plugin reload, genuine SessionStart evidence and the
next supported hook opportunity. No tests were added solely for documentation wording.

## Validation

Node 26.13.0 and pnpm 12.18.0; independent frozen installation passed.
First ordered build, typecheck and full workspace test passed: 1,000 tests (41 protocol,
222 hub, 329 agentd, 408 CLI). Five new controlled diagnostic cases cover SessionStart and
acknowledgement failure records, pre-cleanup capture, privacy, original/cleanup failure
preservation, reporting failures, silence and bounded storage. Existing RPC trace tests
continue to cover unknown method/error redaction and pending-response snapshots.

After adding the static daemon.runtime/status trace methods, final ordered build and
typecheck passed, but the workspace test gate failed: 999 passed, one failed. The matching
PostToolUse activity-cwd case failed during fixture SessionStart, before activity delivery.
The new report retained SessionStart failed / ipc-hello / ipc-timeout together with the
original success assertion. Client whoami dispatch occurred at 592.043 ms, hub session.upsert
dispatch/response at 690.693/691.915 ms, and client hello timeout at 697.939 ms (105.896 ms
elapsed). Times are test-local monotonic measurements, not wire correlation. The hub response
does not prove the client completed hello. This observed failure verifies the new diagnostic
path under the full suite; it does not establish the delay's cause or resolve #25/#19.

Private logs: /tmp/hook-feedback-final-{build,typecheck,test}.log (failure evidence at
lines 72–121 of the test log). The earlier passing run remains in
/tmp/hook-feedback-{build,typecheck,test}.log. No timer, retry or assertion was changed to
hide the failure. Independent review, QA and packaging belong to the parent workflow.
