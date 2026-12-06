# N05 retained-read source review, round 1

Base: N04 `20189f7`. Scope: private selected-record accessor and unshipped test-addon harness. This is a dependent source candidate, not a production activation.

## Independent lenses

| Lens | Verdict | Evidence and limit |
| --- | --- | --- |
| Correctness | Approve for the private primitive | N03 default callers retain the 1 MiB/null-control behavior; the fixed-key read holds the retained profile and writer lease, checks profile/descriptor before and after, and copies at most 4 KiB of selected payload. |
| Security | Approve for the unexported candidate | N03 private ACL, single-link, held-parent and record-envelope checks remain in force; fixed record name and bound exclude arbitrary path access. No production addon export was added. |
| QA | Static approve for the primitive; runtime gate pending | The new test source covers missing, present at 4 KiB, busy, 4,097-byte refusal, cancellation, expiry, closed profile, and invalid budget. It was not run locally because the native profile test file also contains fault/denial/saturation fixtures. Target Windows/macOS CI must execute it. |

The independent reviewer checked `git diff --check` and reported no verified authority bypass. The test-only Node-API async work queue is not the production bounded two-worker scheduler and does not prove quota or late-completion ownership. In-flight abort/close and blocked OS read behavior require controlled target-host tests before exposing `readSelection`.

## Gates and retained failures

- `pnpm install --frozen-lockfile`: passed with Node 26.13.0 / pnpm 12.18.0.
- Native production and test-addon build: passed (strict native compiler); no native test was run locally.
- Final ordered `pnpm -r build` and `pnpm -r typecheck`: passed.
- First `pnpm -r test`: protocol 53/53, hub 304/304, agentd 359/359; CLI 414/416. Existing CLI operation-timeout and outbox tests timed out. Original log: `/tmp/kom-n05-retained-workspace-test.log`.
- Final `pnpm -r test`: protocol 53/53 and hub 304/304; agentd 358/359, with existing generation-fence restart test exceeding 5 seconds. CLI did not run in this attempt. Original log: `/tmp/kom-n05-retained-final-test.log`.

The two failed workspace attempts are not a green gate. Their different timeout locations and later successes elsewhere do not establish a cause. No test deadline, fixture, durability setting, or production path was changed to hide them.

## Hosted target qualification at the source head

At exact source head `c0f512633a285fc66a2a45a400514f31d128a1c1`, the push and draft-PR workflows completed successfully: native Windows, macOS and Linux jobs, Linux release checks and secret scans. The new retained selected-record test ran and passed in Windows job `146261966237` and macOS job `146261965869`; the corresponding PR jobs also passed. This verifies the private primitive on those target runners. It does not explain the two local workspace timeouts or satisfy the production scheduler, credit accounting, late-completion, and vendor-session gates.
