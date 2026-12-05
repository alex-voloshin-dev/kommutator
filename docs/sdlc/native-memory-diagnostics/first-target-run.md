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
