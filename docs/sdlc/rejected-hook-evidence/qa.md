# Rejected hook evidence QA

## Result

PASS on 2026-12-02 in the isolated `kommutator-rejected-hook-evidence` worktree.
QA used Node 26.13.0 and pnpm 12.18.0 through the private toolchain PATH and ran
packaging only after the implementation engineer released dist ownership.

`pnpm release:check` exited 0 on its first QA run. Frozen install, audit (no known
vulnerabilities), version/hosted-plugin checks, ordered build/typecheck/test,
163 script tests, fresh export checksums/identities/notices, both vendor smoke
checks and exported synthetic end-to-end flows passed. Workspace totals were
995 tests in 81 files: 41 protocol, 222 hub, 329 agentd and 403 CLI. No failed,
skipped or cancelled script tests. `git diff --check` also passed.

Full private evidence:
`/home/avav25/.local/state/kommutator-maintenance/ci-46878719404/qa-release-check.log`.
The compiled nonstalled rejection took 114.169 ms; the controlled stalled-write
case took 185.764 ms. Both were below the 200 ms target and unchanged 300 ms limit.
These observations do not establish a latency improvement or all-run timing bound.

## Coverage review

Tests added by QA: none; the implementation's added cases close the relevant gap.

- The compiled rejection retains exact `ipc.hello` traffic, exit 0, empty stdout,
  empty normal stderr, unchanged process timing checks and privacy checks.
  Retained observations allow only attempted or failed; failed requires exact
  registration-rejected/ipc-hello details. Success is never accepted.
- The stalled variant requires exactly the fixed fixture marker and empty
  observations. The preload intercepts writeFile only after the real O_TRUNC
  open, within a guarded private temporary observation directory and exact hook
  invocation. IPC and production timers are untouched. This proves that an
  observation write was reached and deliberately interrupted.
- Completed SessionStart and UserPromptSubmit coverage uses real runHook and
  observation storage with controlled IPC failure. Each requires exactly one
  terminal failed/registration-rejected/ipc-hello observation, no output, exact
  intended RPC call, one close, no spawn and no raw root/path/credential leak.
  Thus completed persistence remains mandatory independently of process deadlines.

QA inspected the retained historical CI log and controlled baseline log. Both
failed the old unconditional observation assertion with an empty array after
prior process/IPC checks. The controlled baseline recorded 190.435 ms and required
its stall marker before failing. This demonstrates a reachable assertion/contract
mismatch; neither log proves the precise historical CI interruption point.

## Defects and limits

No candidate defects or QA failures surfaced. No production source, timers,
identity or receipt contracts changed; QA modified only this report.

The separate historical in-process activity-cwd acknowledgement failure remains
unexplained under #25. This test repair does not diagnose or fix it. Linux x64
synthetic export qualification does not imply live vendor or other-platform
acceptance. Day-long, physical subnet and reboot gates remain open. No release,
deployment, service restart, hook installation or production stress test occurred
as part of QA.
