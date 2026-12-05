# N02W/N02M memory diagnostic increment

Status: source candidate, awaiting independent review and hosted target execution.
Base: aea55394fcd723b2b56cda7e26a5d41b8f37b52f. No production integration or release.

The approved [native plan](../desktop-platform-clients/plan.md) requires supported memory
checks separately for Windows x64 and macOS ARM64. This increment adds a manual-only
`native-memory.yml` workflow and a separate isolated ASan build/run path. The ordinary
foundation workflow and production code/build/packaging are unchanged.

See the [runner contract](../../../native/platform-foundation/memory/README.md) for the
exact detection control, build/runtime provenance, budgets and exclusions. A deliberately
faulty test addon must demonstrate an actual heap-buffer-overflow write diagnostic in the
pinned Node process. This cannot be replaced by an executable-only canary. Empty Node,
real-addon load/close and the entire ordinary foundation suite must then succeed under the
same scoped runtime environment. No suppressions or security-policy adjustments are used.
Leak detection is explicitly outside this ASan access gate, not claimed as passing.

## Checks actually performed

- Node 26.13.0 syntax check of `memory/run.mjs`: passed.
- `node --test native/platform-foundation/memory/control.test.mjs`: 3/3 passed.
  Includes rejecting zero exit, generic faults, wrong access diagnostics, timeout and
  capture overflow; actual bounded child timeout and overflow were exercised.
- Linux control only: compiled the new test-only canary using g++ with ASan;
  empty pinned Node exited 0; the addon canary exited by SIGABRT and reported the expected
  `heap-buffer-overflow` / `WRITE of size 1`. This validates the canary mechanism on Linux,
  not Windows/macOS runtime interception or the foundation suite.
- `git diff --check`: passed for tracked changes; new files are pending review.

No Windows/macOS ASan run, full workspace build/typecheck/test, release gate, release,
service restart or native memory acceptance is claimed. The change is diagnostic workflow
and test-only source; the assigned local gate is the targeted runner checks and canary
control. Normal foundation CI remains required independently. Prior native/hosted failures
remain retained and unexplained unless their original evidence proves a cause.

## Remaining gates

Independent correctness/security review, hosted compiler/runtime discovery and actual
positive detection controls, then complete target addon suites. Unsupported runtime loading
must remain a failed experiment. Passing this lane cannot establish leaks, Node/V8 internal
instrumentation, cross-user isolation or real client operation. N03 and later native source
need their own affected test coverage; qualification is not transitive.
