# First native ASan target run and driver correction candidate

[Manual run 47469533360](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47469533360)
executed exact source `adef2412c9de72a12aa83077eea9b5c249c98249`, with clean checkouts.
This report preserves both target outcomes. No product release or service change occurred.

## Windows x64: scoped ASan access gate passed

Windows Server 2022 (10.0.20348), Node 26.13.0, installed MSVC toolset 14.44.35207, compiler 19.44.35230.
The compiler-matched `clang_rt.asan_dynamic-x86_64.dll` was used with the recorded flags.

- Empty Node baseline: exit 0, no ASan reports.
- Direct instrumented addon canary: exit 3, one expected heap-buffer-overflow WRITE report.
- Descendant canary: child announced ready and exited 3; parent deliberately exited 0;
  one expected child report was collected and rejected by the normal real-stage gate.
- Real addon load/close: exit 0, no ASan reports.
- Complete instrumented foundation suite: **16/16 passed**, zero failed/skipped;
  11,071.776 ms reported duration, no ASan reports.

The manifest retains exact compiler/runtime/Node/source and binary hashes. This establishes
that target's scoped address-error diagnostic on this source, not leak/UB/race qualification,
uninstrumented Node/V8 safety, cross-user isolation, N03 coverage or real vendor support.

## macOS ARM64: compilation failed before any ASan controls

Darwin 24.6.0, Node 26.13.0, Xcode 16.4's Apple Clang 17.0.0 (clang-1700.0.13.5). Compilation exited 1 at the first
`#include <atomic>`: `fatal error: 'atomic' file not found`. No addon binary, baseline,
canary or foundation suite executed; macOS memory acceptance remains open.

The evidence proves an unintended driver-path change: `xcrun --find clang++` returned
`.../usr/bin/clang++`, while `realpathSync` converted the executed command to `.../usr/bin/clang`.
Clang [parses driver mode from the executable name](https://clang.llvm.org/doxygen/ToolChain_8cpp_source.html).
Therefore resolving a compiler alias before execution is not semantics-preserving.
It is not yet proven that this change alone caused the missing header on this Apple runner.
Local Linux has g++ but no available clang/clang++ installation; no matching compiler A/B
execution is claimed.

## Narrow correction and controlled next observation

Preserve the discovered absolute driver spelling for execution; retain resolved binary path
and SHA-256 separately for provenance. No SDK/include-path/environment/compiler-mode override
is added. A portable regression verifies that alias and resolved binary remain distinct,
with hashing against the binary and invocation against the selected alias. Invalid discovery
paths remain refused.

The next reviewed macOS attempt records two bounded syntax-only `<atomic>` probes: the old
resolved-name command and selected C++ driver, with identical source/options/environment.
The selected driver must pass; the resolved-name observation cannot enable a fallback.
This comparison will distinguish an alias-related header failure from an additional toolchain
or SDK problem instead of retroactively inferring the cause from a green retry.

Local corrected runner controls: **11/11 passed**, zero skipped; syntax check passed.
Existing canary, descendant-report and budget assertions remain unchanged. Source review and
independent QA must complete before push and one actual target rerun. Windows success is
preserved as historical exact-source evidence, not silently reassigned to the new candidate.

Private original evidence is retained under
`~/.local/state/kommutator-maintenance/dec04-native-clients/native-memory-first-target/`.

Original manifest SHA-256:

- Windows: `f4bb333880dd501a4d22e2937f9f18fd2f863109519bfef2758e21d363396b91`.
- macOS: `c5fde50b4e513233c8c03afba6751f110613bdbf63097a2a9b9c92b713fa8963`.

## One authorized driver-correction attempt: macOS still fails

[Run 47470433312](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47470433312)
executed exact correction source `64d9d5bfe12721f39d26aabcd4398eae19dabfe1`.
The Windows matrix cell passed; macOS failed. No automatic or manual rerun followed.

The macOS same-source `<atomic>` control produced **exit 1 for both `clang` and `clang++`**,
with null error/signal and identical missing-header diagnostics. Preserving the C++ driver
is semantically correct, but it did not resolve this runner's header failure. This controlled
observation refutes alias loss as a sufficient explanation of the observed missing header.
The selected-driver gate stopped before building the addon or running ASan controls.
SDK/header discovery remains unresolved; no include paths or SDK settings were changed.

Windows again passed empty Node, direct canary (exit 3), ready descendant canary (child exit
3, parent exit 0, expected report detected), real-addon load/close and **16/16** instrumented
foundation tests, zero skipped (12,614.9483 ms). Real stages had no ASan reports. This is
scoped exact-source address-error evidence, with the same exclusions as the first run.

The complete manifests/logs are retained privately in
`~/.local/state/kommutator-maintenance/dec04-native-clients/native-memory-driver-target/`.
Normal source CI is independent of the failed macOS memory experiment. PR 66 remains draft;
no merge, production action, release or further target experiment is authorized by this result.

## SDK discovery observed without fallback

[Run 47471712950](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47471712950)
executed exact source `76a5bb21262a509556eaeececedcb79caff175ad`. All ten bounded SDK
snapshot commands completed with null error/signal. SDK15.5/build24F74 was installed.
All seven inspected compiler-environment variables were absent.

| Invocation of the same atomic probe | Isolated cwd | Foundation cwd | Recorded SDK header search |
| --- | --- | --- | --- |
| Absolute Xcode clang++ | exit1 | exit1 | No `-isysroot`; SDK libc++ path absent |
| Ordinary `/usr/bin/c++` | exit0 | exit0 | `-isysroot .../MacOSX.sdk`; SDK `usr/include/c++/v1` present |
| `xcrun --sdk macosx clang++` | exit0 | Not repeated | `-isysroot .../MacOSX15.5.sdk`; SDK libc++ path present |

Verbose output identifies the same underlying Apple Clang17.0.0. This establishes an
invocation-dependent SDK discovery mechanism for the observed missing atomic header, with
cwd excluded by this control. It does not qualify ASan or explain unrelated historical
failures. The existing direct selected-driver check still failed and stopped the job before
addon compilation/canaries. No successful alternative was used as a fallback.

Windows again passed both canaries, baseline/load-close and16/16 instrumented foundation
tests, zero skipped,12876.2895ms; real stages had no ASan report. The descendant announced
ready, exited3, and its parent exited0 while the report was correctly caught. No rerun followed.

Evidence directory: `native-memory-sdk-target/{macos,windows}` under the private maintenance
root. Manifest SHA-256: macOS `3641f9af08676fe1242ed86d2514f03b144edd6d09fa86070883befc79cc389c`;
Windows `a15bf635e5e6bd47364d941c3ce38a9615bb55a17ad83cb63650790e843d66e8`.
A reviewed invocation correction and actual ASan execution remain separate next steps.

## Fixed SDK invocation: run 47472458290

Exact source e1a27dd254447b754789e552612b14a3b21af8c7, one dispatch and no rerun.
The macOS selected SDK header control, resource discovery, foundation and canary
builds all passed. Empty Node baseline passed without ASan reports. The direct addon
canary produced the required heap-buffer-overflow WRITE of size 1 and SIGABRT.
The descendant parent reached readiness and exited zero; its child aborted with
SIGABRT, but its report said `Interceptors are not working` / ASan loaded too late.
The strict canary gate correctly rejected that unrelated abort. Real-addon load/close
and the foundation suite were not executed. macOS memory qualification remains open;
the SDK compile failure is resolved for this invocation, not the descendant runtime issue.

Windows passed again: 16/16 tests, zero skips, 12169.2514 ms. Both direct and
ready-child canaries generated the expected error; the descendant parent deliberately
exited zero. Baseline, real addon and suite had no sanitizer reports. This is N02
foundation coverage only, not the pending N03 profile source integration.

Retained manifest SHA-256:
- macOS: 7a2344ea8c06d78464f4122f7b05210437d9b7bc1080d21a1a43ba12d73fc36a
- Windows: ab8de0da2bdb6aaf4ed5bf692063b889f544c27fdfc578048617b87d60b2d108

Separately, PR release check 47472456487 failed with hook outcome assertions in
claude-hook-activity-cwd.test.ts (UserPromptSubmit and SessionStart); no cause is
established by the native diagnostic. Native matrix and both secret scans passed.

## Descendant preload A/B: run 47547069916

Exact source a956d5e33600d7fdb1a3dbcd10649460ba3486bb; one dispatch, no rerun.
Both A/B observations completed. Initial DYLD preload metadata was present (146 bytes,
SHA-256 cd1f9b8224282a6edf545aecb1dd032d2b92535362baca1717463aa27c65ad6c).
Both preloaded parent JavaScript snapshots found that variable absent. The default
child received no variable, reported readiness without it, then aborted with the
358-byte interceptor-loading error. The explicit child was supplied the exact same
runtime hash; at JavaScript readiness the variable was absent again, but it produced
the required heap-buffer-overflow WRITE of size 1 and SIGABRT (6552-byte report).
ASAN_OPTIONS remained unchanged within each parent/child pair; the two pairs used
separate log paths and therefore different metadata hashes, as designed.

This directly observes preload environment removal before JavaScript on the installed
Apple runtime and demonstrates that explicit same-runtime child injection remedies
this controlled canary failure. It does not independently identify the native function
performing removal; upstream StripEnv is supporting source evidence. No interception
checks or stripping policy were disabled. The original unchanged descendant canary
then failed with the same late-load report. Real-addon load/close and suite did not run;
macOS native-memory qualification remains open. N03 profiles remain outside this source.

Windows passed 16/16, zero skips, 8176.5012 ms, with both expected canaries and no
reports from baseline/real-addon/suite. Manifest SHA-256:
- macOS: e646661d11be4413027717301f3c61e016a710972f841c4c3cd2ea003e72be94
- Windows: 6ffb96fbd1338edbb7a5147abc70f3d1f7aef50f15cead68b8280a1a7c9a257c

Previous PR release failure 47472456487 remains unexplained by this evidence; the
contemporaneous branch release 47472452371 passed. These are separate observations.

## Inheritance repair: run 47547777366

Exact source05b0792485ebe1aca422503a7c4038aa264ace23; one dispatch, no rerun.
Both targets compiled foundation with profiles.cc linkage. On macOS the controlled A/B,
corrected empty baseline, direct and strict descendant canaries, and real-addon load/close
all passed. The foundation-suite Node test worker then aborted on the interceptor-loading
error before executing the14 foundation tests (file-level test failed, exit1). The report
remains a gate failure. Import propagation alone did not establish early runtime loading
for that test-runner process boundary. Its precise launch mechanism remains under inquiry;
no suite isolation or interceptor check was weakened.

Windows passed16/16, zero skips,13029.4521ms, with strict canaries and no reports in real
stages. N03 source linkage is present, but profile behavior is not exercised by this lane.
Manifest SHA-256:
- macOS:60087679436e217db122f1c7082ab5d37064435ca55e5c2a25d0aaae91c9b951
- Windows:b35f630eb169e06c4b29ee9599ba32b48b8cced2492b07572f7d25335df02ef4

All prior target and ordinary-CI failures remain separate retained evidence.

### Read-only coordinator follow-up

Pinned local Node26.13.0 was inspected through its embedded `internal/main/test_runner`,
`internal/test_runner/runner`, `internal/process/pre_execution` and
`internal/modules/run_main` sources. The test entry invokes its runner directly; ESM
--import execution belongs to the user-entry run_main path. The isolated-file worker
is spawned with opts.env or process.env.

A bounded local control used only --import data-URL PID metadata and --test /dev/null,
with no file edits, preload restoration or native addon. Coordinator PID995266 spawned
worker995272. The only import record was pid995272/ppid995266/context child-v8; there
was no coordinator import record. Exit0, one empty-file test passed, no signal/error.
This concretely reproduces the missing coordinator ESM import on pinned Linux Node26.13.0.
It supports the actual Mac test-worker launch explanation but does not itself observe
Apple coordinator environment. The earlier PID-marker control proved worker import,
not coordinator preload. No further target run or repair was attempted.

Next diagnostic should record coordinator/worker launch phases on the exact target,
with only allowlisted presence/hash metadata. A synchronous --require preload may run
at coordinator initialization (unlike ESM --import), but must be separately demonstrated
and reviewed before replacing the current diagnostic bootstrap. Programmatic test.run
would likewise require preserving test isolation and reporter/exit semantics. Neither
alternative is implemented or qualified here.

## Qualified foundation address gate: run47548415840

Exact source50c35086dc8aaab8261ea703c34c5ef4bdd6086e passed both targets on its first
attempt. macOS14/14 passed, zero skips,1469.562375ms; Windows16/16 passed, zero skips,
13750.4914ms. Baseline, real-addon load/close and foundation suite exited0 with no ASan
reports. Direct and ready-descendant canaries produced the required heap-buffer-overflow
WRITE1 reports; the descendant parent deliberately exited0 while its actual child failed.
The Darwin CJS preload completed coordinator and descendant initialization without
suppressing interceptor checks. The unchanged A/B diagnostic remains separate.

Ordinary exact-source branch47548416230 and PR47548420397 release checks passed,
as did both native matrices and secret scans. This qualifies only the executed N02
foundation address-error cases. N03 source was linked but its profile fixtures were not
executed; leak/race/UBSan/NodeV8/native-vendor gates are not claimed. Earlier failed runs
remain evidence and unrelated historical IPC/hook failures are not explained by this pass.

Manifest SHA-256:
- macOS:1ad1257ed963a915b43633a17125f926606884e373e3ea65774888384acf91c9
- Windows:7f16204e2aaadecc8b2f5fe3f63c780b725b0611ae8820e8fb654ef297bfaa10

Structured source/binary/stage evidence is retained in
spikes/evidence/2026-12-05-native-memory-qualification.json. Final documentation-only
publication must retain identical executable sources and workflow; no manual target rerun
is necessary for that documentation-only change. Ordinary final-head CI remains required.
