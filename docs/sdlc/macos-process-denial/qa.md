# Independent QA — macOS denial diagnostic

Reviewed candidate `51081e2a443997b55c379f913ec6327df7ffd4e6`, including the
native diagnostic, shared Process implementation, monotonic budget helper and real
slow-child controls. Scope is diagnostic-only; no production integration is qualified.

## Executed checks

With pinned Node 26.13.0 in this isolated worktree:

```sh
node native/platform-foundation/build.mjs
node --test native/platform-foundation/test/foundation.test.mjs native/platform-foundation/test/diagnostic-budget.test.mjs
git diff --check
```

- Linux native build passed.
- All 17 tests passed, zero failed/skipped: 15 ordinary native controls and two budget
  controls. Total reported duration was 849.058844 ms.
- The aggregate deadline test observed timeout and rejected both a subsequent deadline
  check and another invocation. The per-command timeout test failed the slow child while
  preserving the larger total budget. These use real child processes, not timer mocks.
- Independently compiled `macos-denial-harness.cc` in a disposable directory with
  `c++ -std=c++17 -Wall -Wextra -Werror`. Against the live QA controller PID, Linux baseline
  returned exit 0 and baseline JSON; requested denial returned exit 1 with empty stdout.
  Temporary compiler output was removed. Linux cannot qualify the macOS denial branch.
- Diff check passed. QA changed only this report, without weakening tests, changing
  production code, running broad workspace builds or touching services/configuration.

## Assessment and remaining gates

No new defect was found in this pass. The runner checks the remaining monotonic budget
after each synchronous invocation and before success. It preserves failure-stage evidence
and cleanup failures. The native diagnostic requires actual EPERM/EACCES and uses the
shared Process implementation; denial is neither fabricated nor accepted from a platform
guard. The ordinary addon suite remains separate and precedes the macOS diagnostic.

Actual ARM64 macOS compilation, sandbox utility/profile recognition and access denial
remain hosted execution gates. This Linux pass does not establish any of them, ordinary
user security, installed-client behavior or a hard OS wall-clock bound. OS scheduling and
termination may exceed the nominal budget; such an overrun must not qualify success.
Earlier review findings and historical failed attempts remain recorded in implementation
and review reports rather than being erased by these successful controls.

## Hosted target follow-up

Source `51081e2` passed native matrices 47465376516 and 47465401433 on Node 26.13.0.
The macOS ARM64 runner reported Darwin 24.6.0: ordinary suite14/14 and budget controls2/2
passed, then the isolated diagnostic observed raw proc_pidinfo bytes136/errno0 before
sandboxing and bytes0/errno1 (EPERM) under the fixed process-info denial policy. Both
shared native snapshots were unknown/null; the unsandboxed owned target retained its live
birth afterward. Windows16 and Linux15 ordinary tests plus both budget controls also passed.
Full release gates 47465376378/47465401443 and secret scans passed.

This establishes controlled native process-info denial on that observed runner. It does
not establish all exported Node-API denial behavior, cross-account isolation, remaining
native memory gates, installation or real vendor clients. Deprecated SBPL remains confined
to this diagnostic; no shipping dependency or host policy is changed.
