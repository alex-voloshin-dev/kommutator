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

## Round 3: diagnostic-only inheritance repair candidate

The actual A/B evidence from run 47547069916 is preserved in first-target-run.md.
A diagnostic-only Node import now restores the same hash-verified runtime preload
into the current process environment after ASan has removed it, for subsequent Node
children. It does not inject a runtime into the already-running process. Initial loader
injection and all strict canaries remain necessary to establish instrumentation.

The runner supplies a deterministic file-URL `--import` through child-only NODE_OPTIONS,
refusing any existing NODE_OPTIONS or diagnostic config variable. NODE_OPTIONS covers
fresh spawnSync as well as fork inheritance and Node test workers. A private exclusive
0600 config records runtime path/hash. Each import requires Darwin, a no-follow regular
config owned by the current UID, exact mode0600 and at most8192bytes; bounded reads and
runtime hash verification precede mutation. A different existing DYLD value is rejected.
ASAN_OPTIONS, including the stage-specific report path, is never changed by the import.
The manifest records preloader/config hashes and the selected option. The private config
extension is excluded from the workflow's JSON/log artifacts. No production import exists.

Child inventory: runner stage spawn; Node --test worker; child-canary fork; foundation
process/lease fixture forks; foundation GC fresh spawnSync. The fixture child launches no
additional children. Linux Python and Windows PowerShell/native harness branches are
outside the Darwin lane. No ordinary fixtures are patched. A/B observations still use the
original environment; qualification baseline/direct/descendant/real/suite use the corrected
one uniformly. No canary/report assertions, timeout or sanitizer policies are weakened.

Local controls:31/31passed, zero skips; syntax/diff checks passed. Actual fork, spawnSync
and test-worker subprocesses verify per-process import execution with PID markers, not
fake dylib loading. Unit controls verify policy preservation, wrong-runtime/hash rejection,
unsupported platforms and option conflicts. Actual Apple qualification remains pending
independent review/QA and one authorized target run. This is not N03 profile coverage.

## Integrated round-3 review gate

Local candidate 78cefb8 integrates origin/main8ddde3b while preserving N03 profiles.cc
linkage, Windows bcrypt and Unix hidden visibility. The source includes N03 but the
memory lane exercises foundation behavior only; no profile-memory qualification is claimed.
Independent internal and external reviews approve; private records are
`preloader-review-round3.md` and `memory-preloader-external-round3.log`.
QA passed the31 focused controls plus7 additional controls. Integrated local31/31,
syntax and diff checks passed. This authorizes one exact-head hosted experiment;
all original canary/report gates remain mandatory. No merge or production action is
implied by source approval. Earlier target and ordinary-CI failures remain recorded.

## Round 4: synchronous coordinator preload

A bounded local Node26.13.0 PID-marker control established that CJS --require executes
in coordinator997142 and isolated worker997148, unlike the retained ESM negative
control. The diagnostic now uses a tiny CJS require entry and one shared CJS validation
core; ESM probe/runner/tests consume the same core. This narrowly scoped test-only CJS
exception permits synchronous startup and does not add production imports or duplicate
the verifier. Fixed NODE_OPTIONS contains a quoted absolute path derived from a file URL;
control/quote/backslash-injection paths and prior option/config conflicts are refused.
The file URL and entry/config/source hashes remain manifest provenance.

Private config ownership/mode/no-follow/size, runtime hash, platform and different-DYLD
checks are unchanged. ASAN_OPTIONS/report paths, A/B original environment, strict canaries,
subprocess limits and suite assertions remain unchanged. N03 linkage remains present but
profile-memory behavior is not qualified by foundation fixtures.

Focused32/32 passed with zero skips; syntax/diff checks passed. Actual subprocess controls
verify fork, fresh spawnSync, and separately assert both coordinator PID and worker PPID
for --require while preserving the ESM negative case. The first new phase test failed
because it inherited NODE_TEST_CONTEXT from its own test worker, incorrectly labelling
its coordinator. Clearing only that synthetic-control context reproduces the standalone
runner; the production diagnostic does not override NODE_TEST_CONTEXT. This correction
does not explain or erase the previous actual Apple worker failure.

Actual Apple qualification remains pending independent round-4 review and one authorized
run. No hosted retry, merge or production action occurred during this implementation.

Round-4 independent security/correctness review and external review approve the frozen
CJS change. QA passed32 focused controls plus7 additional controls, including real quoted
path invocation. External evidence is retained as `memory-require-external-round4.log`.
This permits one exact-head hosted qualification attempt; successful source review alone
is not native qualification. No retries or merge are authorized by this record.


Final observed result: manual run47548415840 at50c3508 passed macOS14/14 andWindows16/16,
including all strict canaries and empty real-stage reports. See first-target-run.md and
spikes/evidence/2026-12-05-native-memory-qualification.json for exact hashes and limits.
This completes the scoped foundation address gate, not profile-memory or vendor gates.
