---
type: release
feature: transaction-error-preservation
status: draft
version: 0.19.1
changelog:
  - "Preserve the primary hub transaction error when rollback also fails."
  - "Skip inbox traversal for pending native delivery without required process evidence."
  - "Capture bounded backlog-recovery timeout evidence before test cleanup."
breaking: []
---
# Kommutator 0.19.1 candidate

Not published or deployed. The release workflow selected a patch increment from
0.19.0 for the transaction helper repair. No database schema, runtime contract,
wire response, retry, durability or hook deadline change is introduced.

Real SQLite INSERT OR ROLLBACK reproduced primary-error masking on the baseline.
The helper now retains primary and rollback failures as an AggregateError with a
static message and primary cause. Successful rollback preserves the original
thrown value. Double failures remain local diagnostics and generic remote internal
errors, including when the primary is RpcFault; they do not prove non-commit.

Independent correctness/API/security and external reviews approved the repair.
QA strengthened four boundary cases and passed ordered build/typecheck and 973
workspace tests. The exact-version ordered gate subsequently failed the unchanged
resync transport test: protocol 41 and hub 222 passed; agentd 324 passed/1 failed at
its 5000 ms backlog wait; CLI was not reached. One focused instrumented run passed,
with pending 200, epoch 1 and no observed transport/connection/core errors. Total
4099 ms includes seeding and synchronization, not only backlog recovery. The original
failure lacks that state and remains unexplained. A passing repeat does not erase it.

## Not validated

No historical storage/availability cause is declared fixed. Actual disk-failure
conditions, real model dialogue, native idle wake, physical subnet denial,
unattended Windows reboot and day-long message delivery are not established by
these unit/process tests. Issues #9/#19/#22/#25 remain open. No production disposition
or resend is performed. Diagnostic phase design is separate future work.

## Additional qualification evidence

The second ordered exact-version gate again stopped in the same resync transport
test after protocol 41 and hub 222 passed. Agentd passed 324 with one failure;
CLI and packaging were not reached. Timeout diagnostics captured 184 pending
items after 5121 ms, epoch 1, connected transport, empty outbox and no recorded
connection/link errors. This does not identify the underlying cause.

One bounded isolated profile then passed with all 200 pending items after
3252 ms and 3815 ms total test duration. Cursors advanced in eight-item pages;
three complete 25-page scans occurred across synchronization paths. Pending
queries consumed 561 ms wall time; hub dispatch consumed 2695 ms wall time.
These overlapping measurements are not an additive timeline and do not
establish that polling caused either failure. A further method-attributed
control passed: 25 inbox.list calls took 2583.9 ms wall time, compared with
278.8 ms for 75 resync page calls. This identified avoidable inbox work for the
fixture owner without process evidence, not the historical timeout cause. The
new early guard rejects this necessary-condition failure before inbox traversal;
the fresh post-I/O authority checks remain unchanged. Baseline behavior tests
failed for missing PID, birth and both; the valid-owner control passed. Candidate
focused daemon-core/resync checks passed 136 tests. No deadline, assertion or durability setting was weakened.

Final independent ordered build/typecheck and 977 workspace tests passed after
the narrow guard (41 protocol, 222 hub, 329 agentd, 385 CLI). This qualifies the
reviewed behavior under those tests; it does not explain the previous two
timeouts. The full local release gate passed: 977 workspace and 163 script tests, audit,
integrity, clean-PATH smoke and synthetic exported E2E. Publication, public
installation and deployment checks remain pending.
