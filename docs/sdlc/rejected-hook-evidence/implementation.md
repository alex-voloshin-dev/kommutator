# Rejected hook evidence at the process deadline

## Scope and evidence

Test-only follow-up to the [hook observation contract repair](../hook-observation-process-contract/implementation.md).
Main CI run [46878719404](https://github.com/alex-voloshin-dev/kommutator/actions/runs/46878719404)
failed the mandatory terminal-observation assertion in `hook-failure-process.test.ts`.
Exit 0, empty stdout/stderr, the 300 ms process bound and exactly one `ipc.hello`
had already passed. Elapsed time was 173.755 ms; observations were empty. This
was not a no-IPC failure. The log does not prove exactly where the child stopped,
or that it consumed the server's rejection before exiting.

The compiled entrypoint has a 140 ms deadline. Diagnostic storage is best effort;
a truncated or interrupted slot may yield no readable evidence. An unconditional
terminal record exceeds that contract. The separate in-process activity-cwd CI
failure remains unexplained under #25; this repair does not address it.

## Controlled proof and repair

The existing synthetic observation-write preload now also accepts the exact
private `kom-hook-failure-process-*` home plus `hook UserPromptSubmit --vendor codex`
invocation. It opens the real observation slot with O_TRUNC, then stalls its write.
No hook or IPC timer changes. With the original terminal assertion still present,
the controlled test failed with observations=[] at 190.435 ms, after verifying
exit/output, the explicit stall marker, time bound and exact hello request.
This proves the assertion mismatch, not the historical CI timing cause.

The process test retains those behavioral checks and prohibits false success.
Any retained record must be attempted or the exact failed registration outcome;
the controlled stalled case requires empty observations and the fixed marker.
Completed-run tests independently call real `runHook` and real observation storage
to completion for SessionStart and UserPromptSubmit with a controlled rejected IPC
boundary. Both require exactly one terminal failed/registration-rejected/ipc-hello
record, no output, one close, no spawn and no raw root/path/credential disclosure.

Production source, authority, receipt behavior, and 90/140/300 ms timers are unchanged.
No release, deployment, restart or production stress test is part of this change.

## Validation

Isolated worktree based on `6dd40f7`; Node 26.13.0 and pnpm 12.18.0.
Frozen installation passed. Focused hook-failure-process, hook-rejection-outcome
and process-reliability suites passed (13 tests). Ordered `pnpm -r build`, `pnpm -r typecheck`, `pnpm -r test`
passed: 995 workspace tests (41 protocol, 222 hub, 329 agentd, 403 CLI).
`git diff --check` passed. No candidate gate failures were observed. Independent review, QA and packaging are parent-workflow gates.

Durable private evidence is in
`/home/avav25/.local/state/kommutator-maintenance/ci-46878719404/`:
`full.log`, `install.log`, `baseline-build.log`, `controlled-baseline.log`,
`focused.log`, and ordered `build.log`, `typecheck.log`, `test.log`.
