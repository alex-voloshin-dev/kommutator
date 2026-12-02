# Hook feedback diagnostic QA

## Coverage review

Independent QA reviewed the activity-cwd wrapper, bounded RPC trace and five new
controlled hook diagnostic cases, plus seven existing RPC trace cases. The cases
cover setup/SessionStart and acknowledgement failures, capture before teardown,
allowlisted observations, privacy redaction, 64-record bounds, original and cleanup
error preservation, reporter/location failure, expected-rejection silence, and
pending RPC snapshots. No additional high-value coverage gap required a test change.
Tests added by QA: none. No implementation, assertion, retry or timeout was changed.

## Observed results

Node 26.13.0 and pnpm 12.18.0, Linux x64, candidate based on `2bdc0d4`.
Heavy commands ran after the coordinator granted the slot.

- One unchanged focused control passed: 28 tests across activity-cwd (16), new hook
  diagnostics (5), and existing RPC tracing (7).
- The first QA `pnpm release:check` failed in the existing agentd unsafe-permissions
  test at `project-contexts.test.ts:58`: 591 passed, one failed; CLI and later release
  stages did not run. This was a QA launcher environment mistake. Applying umask 077
  to protect log files also applied it to the test process, so its requested mode
  0644 became 0600. A separate synthetic Node probe observed exactly 0600 under
  umask 077 and 0644 under umask 022. This is not evidence of a candidate defect.
- After diagnosing that failure, QA precreated private mode-0600 logs and restored
  normal umask 022, then ran the full release command once. It passed frozen install,
  audit, version/catalog checks, ordered build → typecheck → workspace tests
  (1,000: protocol 41, hub 222, agentd 329, CLI 408), 163 script tests, export/checksum
  verification, clean-PATH smoke and synthetic plugin export end-to-end tests.
  Exit status: 0. Build emitted existing private shared-type DTS warnings, but passed.

The environmental correction changed only the QA launcher. Both release attempts
and their exit statuses remain available; the passing attempt does not erase the first.

## Preserved failure and unresolved limits

Before the control, QA preserved and inspected the implementation's final ordered
run: 999 passed, one failed. The matching PostToolUse activity-cwd case failed in
fixture SessionStart, with observation `failed / ipc-hello / ipc-timeout`. Its trace
shows whoami dispatch at 592.043 ms, hub session.upsert dispatch/response at
690.693/691.915 ms, and hello timeout at 697.939 ms (105.896 ms elapsed). The original
success assertion remains in the log. These are test-local times, not wire IDs;
hub response does not prove completed client hello. The earlier implementation run
of 1,000 passing tests is retained as separate evidence, not claimed as a QA execution.

The new diagnostic path preserved useful phase/reason evidence before fixture
cleanup in that real failure. Neither the focused control nor the passing release
establishes the broader delay's cause or resolves #25/#19. Historical CI failures
remain unproven as to cause. Day-long, subnet, reboot, remote vendor, actual vendor
acceptance and other-platform gates remain open; release qualification used only
synthetic Linux x64 fixtures.

## Private evidence

Durable directory: `~/.local/state/kommutator-maintenance/dec02-hook-feedback/`
(mode 0700; logs mode 0600).

- Original implementation logs: `hook-feedback-{build,typecheck,test}.log` and
  `hook-feedback-final-{build,typecheck,test}.log`, plus install log. Original
  failed phase and assertion are at final-test lines 72–121.
- QA control: `qa-focused-control.log` and `.exit` (0).
- Initial QA environment failure: `qa-release-check.log` and `.exit` (1).
- Corrected launcher/full release: `qa-release-check-normal-umask.log` and `.exit` (0).

QA changed only this report. No production database access, commit or push occurred.
