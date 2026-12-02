# QA: historical malformed-address disposition

Date: 2026-12-02. Scope: reviewed implementation on `205e5f9` plus the staged
malformed-address amendment and independent waiter regression. Linux x64,
Node 26.13.0, pnpm 12.18.0. Final result: pass, with the earlier unrelated
lifecycle qualification failure retained below.

## Coverage assessment

The four historical positive fixtures cover tracked and untracked bare topic/handle
destinations, mixed valid/invalid recipients and multiple RPC rejection codes.
They assert redacted bounded previews, exact raw payload/replay digests, explicit
application, unchanged raw rows and observations, immutable audit/restart replay,
active queue exclusion, unchanged strict blocked operation results, and no hub
calls on apply or subsequent flush.

The negative matrix checks envelope, JSON, replay, session, recipient bounds/types,
body, enum, ID and numeric corruption, plus missing/corrupt owners, contradictory
observations and non-RPC/pending rows. Rejected application preserves the retained
row and creates no audit. Existing regressions retain unsupported-method and CLI
authority checks, raw row/owner/observation revision invalidation, restart nonce,
audit capacity, board CAS, successor-owner isolation and stale callback guards.
New-send admission remains covered through protocol, MCP, tracked operations and
online/offline daemon agent/human entry points.

Independent QA added one behavior regression to
`packages/agentd/test/dispositions.test.ts`: a tracked send waits behind an unrelated
held board request. Synthetic historical rejection evidence does not make that
undispatched row disposable while its operation waiter exists. Inspection and apply
refuse it without changing its row, observation or audit; after the unrelated request
finishes, the caller returns blocked and the row becomes eligible. No message send
reaches the transport. This exercises the waiter guard separately from the existing
in-flight guard, without accessing private state or changing production code.

## Executed validation

- Focused dispositions suite: 50 passed.
- Final `pnpm release:check`: passed frozen-lockfile installation, dependency audit
  (no known vulnerabilities), version/hosted-plugin checks, ordered recursive build,
  typecheck and 1025 workspace tests (41 protocol, 222 hub, 359 agentd, 403 CLI),
  163 script tests, export verification, both clean-PATH plugin smoke checks and
  exported synthetic E2E.
- Built `outbox dispose --help` exposes `Only accepted value: work-reconciled`.
- No tests, timeouts, production implementation or admission validators were weakened.

## Preserved failures and limits

The first waiter test fixture omitted the tracked request's required `origin` and
`force_wake` fields. Admission correctly rejected it; the original 49 disposition
tests passed. The fixture was corrected to the existing valid request shape and
its pending result captured immediately; the subsequent 50-case run passed.

The first full release check passed build/typecheck and 1024 workspace cases but
failed the stale-socket process lifecycle case: reviewer `whoami` reported that the
vendor session was not registered. Its hook elapsed 205.495 ms, observations were
empty and only the author session appeared at the hub. Qualification stopped before
script/export gates. An existing `KOM_LIFECYCLE_TRACE=1` diagnostic run passed all
six lifecycle cases; the unchanged-source full release check then passed with
umask 022 and trace disabled. Successful diagnostic hooks do not establish the
initial failure's cause. The first diagnostic invocation used a nonexistent package
filter and ran no tests; the corrected `kommutator` filter produced the six-case run.

Evidence is retained outside source under
`~/.local/state/kommutator-maintenance/dec02-malformed-outbox/`:

- `malformed-outbox-qa-dispositions.log` and `malformed-outbox-qa-dispositions-2.log`
- `malformed-outbox-qa-release-check.log` and `malformed-outbox-qa-release-check-2.log`
- `malformed-outbox-qa-lifecycle-diagnostic.log` (no tests) and
  `malformed-outbox-qa-lifecycle-diagnostic-2.log`
- `malformed-outbox-qa-cli-help.log`

No production rows were disposed, messages sent to real sessions, or releases
published. Synthetic Linux qualification does not close live vendor, day-long
delivery, physical-subnet, reboot or other-platform acceptance gates. The initial
lifecycle failure remains an unexplained qualification instability.
