# Darwin descendant preload diagnostic

Run 47472458290 compiled with the fixed SDK wrapper and passed the direct ASan
heap-overflow canary. Its default-fork descendant aborted on an interceptor-loading
error instead. The original report and failed strict gate remain retained. PR release
47472456487 also failed hook assertions while branch 47472452371 passed; these
outcomes are not attributed to the loader issue.

Upstream LLVM17 `sanitizer_mac.cpp` calls StripEnv during early initialization;
its `dyld_insert_libraries_remove.cpp` regression tests removal of the runtime from
DYLD_INSERT_LIBRARIES. This is a hypothesis for the observed Apple runtime, not proof
of that binary's behavior. References:
- https://github.com/llvm/llvm-project/blob/llvmorg-17.0.6/compiler-rt/lib/sanitizer_common/sanitizer_mac.cpp
- https://github.com/llvm/llvm-project/blob/llvmorg-17.0.6/compiler-rt/test/asan/TestCases/Darwin/dyld_insert_libraries_remove.cpp

Two separate diagnostic stages compare a default inherited child environment with
an explicit copy containing only the same hash-verified runtime preload override.
Both parents start with the same runtime; only presence, byte length and SHA-256 of
DYLD_INSERT_LIBRARIES/ASAN_OPTIONS are reported at parent and child readiness.
The driver also records the initial supplied values' metadata. No arbitrary environment
values are printed. Existing runtime/compiler/SDK manifest provenance remains intact.
The runtime read is limited to 64 MiB plus one byte, verifies its expected hash, and closes
the descriptor. Each child has a 10-second timer and 64-KiB discarded-output bound;
each outer stage retains the existing 30-second/report bounds and unique report folder.

Default-child observations must contain exactly one expected interceptor report or
satisfy the unchanged canary assertion; explicit preload must satisfy the latter.
Incomplete commands, absent readiness, zero child exit, missing/multiple reports and
capture errors fail. The original descendant canary gate runs unchanged afterward,
so success of the explicit comparison cannot qualify the ordinary fixture tree.
No strip_env override, suppression, interceptor bypass, SDK/system/signing change,
production change or ordinary suite patch is introduced.

Local targeted controls: 27/27 passed, zero skips; syntax/diff checks passed. Controls
cover metadata redaction/bounds, exact override without parent/policy mutation,
provenance mismatch and actual child readiness/failure reporting. A separate Windows
path-refusal control runs in place of the Darwin-only synthetic subprocess on Windows;
this does not qualify actual Apple runtime behavior. Independent review/QA and one
hosted observation are required; no dispatch has occurred for this delta.

## Round 1 corrections

Independent internal and external reviews both found that the synthetic runtime file
was plain text and would be rejected by Darwin's loader when explicitly preloaded.
The subprocess control now uses default inheritance only. Explicit environment selection
has a unit seam, while genuine explicit dylib loading is required by the hosted A/B
control with the verified compiler runtime. No fake dylib is inserted on macOS.
External evidence is retained privately as `memory-preload-external.log`.

Security review separately reproduced an orphaned ready descendant after outer
REPORT_LIMIT killed its parent: the parent's 10-second timer died with it. A/B stages
now own separate POSIX process groups. Every early timeout, capture/report failure or
spawn error attempts a single group SIGKILL while the direct child remains retained
and has no observed exit; numeric group IDs are never signalled after observed exit.
Unsupported platforms refuse this option. Normal report collection after exit does
not signal a recycled group. The probe's normal parent lifecycle waits for its child.
This does not promise a hard kernel scheduling/reaping deadline.

Actual Linux negative controls confirm ready descendants stop executing on report
overflow and timeout; unreaped zombies are reported as dead, not falsely called reaped.
Windows executes an explicit unsupported-platform refusal control. Ordinary stages keep
their existing behavior; no suite preload propagation or strict-canary assertion changes.
All 27 focused controls passed with zero skips; source is frozen for round-2 review.

## Round 2 source gate

Independent internal review, external review and QA approve the frozen diagnostic.
QA passed 27/27 controls with zero skips, and the original orphan reproduction now
observes the descendant gone. Review records are retained privately as
`preload-review-round2.md` and `memory-preload-external-round2.log` (no findings).
This authorizes one exact-head A/B observation, not macOS memory qualification.
The unchanged original descendant canary may still fail after observations; its
failure must remain visible. No retry or production action is authorized by this gate.
