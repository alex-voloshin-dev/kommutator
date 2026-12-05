# Independent QA — native memory diagnostics

Scope: frozen runner correction on base `aea5539`, with two additional test-only controls.
Reviewed the implementation/review records, runner, canary gate, child control and bounded
report collector. No production source, services, dependencies or target binaries changed.

## Checks executed

Pinned Node 26.13.0:

```sh
node --test native/platform-foundation/memory/control.test.mjs native/platform-foundation/memory/stage.test.mjs
git diff --check
```

Initial controls: 7/7 passed, zero skipped. After QA hardening: **9/9 passed**, zero skipped,
562.391605 ms reported total. Diff check passed. No failure occurred during this QA pass.
The earlier 6/7 fixture-serialization failure remains recorded in `review-change-1.md`.

Added two meaningful behavioral controls:

- Both stdout and stderr overflow in the asynchronous instrumented-stage runner reject
  success and retain bounded output. The previous output-overflow control covered only
  the separate synchronous command runner.
- An existing stage report directory cannot be reused, a subsequent clean stage has no
  inherited report, and the prior report remains present. Expected canary reports cannot
  contaminate a later stage through directory reuse.

Existing controls prove rejection of generic crashes, wrong access diagnostics, zero exit,
timeout, report count/file/aggregate-size/type/name violations, and a zero-exit parent whose
child writes a failure report. Source inspection confirms real stages require both successful
command completion and no reports. Detection controls instead require one expected
heap-buffer-overflow WRITE report and the actual failing child outcome, not merely parent
exit zero. The real ready-then-fault addon mechanism was previously exercised by the engineer;
QA did not repeat that Linux ASan experiment or represent synthetic report tests as actual
ASan detection.

## Verdict and limits

Approve the diagnostic runner/control scope; no new blocking defect found. Actual Windows
x64 and macOS ARM64 compiler/runtime interception, addon canary and complete foundation
suite remain mandatory hosted gates. These tests do not qualify leaks, UB/races, native
client operation or production isolation. Report polling is bounded observation rather
than an OS disk quota; descendant teardown remains subject to the documented hosted/manual
cleanup limits. No claim is made about reports from arbitrary detached descendants writing
after a completed collection. No ordinary fixture assertions or target policies were weakened.
