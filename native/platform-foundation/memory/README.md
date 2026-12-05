# Opt-in native address diagnostics

`native-memory.yml` is a manual, independent Windows x64 / macOS ARM64 experiment.
It does not change the ordinary native workflow, product binaries or release packaging.
Run with pinned Node 26.13.0 and an absolute **nonexistent** evidence directory:

```sh
node --test native/platform-foundation/memory/control.test.mjs native/platform-foundation/memory/stage.test.mjs
node native/platform-foundation/memory/run.mjs /private/temporary/new-evidence-directory
```

Windows requires the same verified headers/node.lib preparation and MSVC x64 environment
as the ordinary native workflow. macOS uses the installed Apple Clang and its matching
ARM64 runtime. The runner rejects other targets. Every run copies the current foundation
source and fixtures into its own output tree and builds there, never into product `dist`.

The sequence is compiler/runtime discovery, instrumented builds, an empty Node baseline,
a deliberate **Node-API addon** heap-overflow canary, a ready-then-fault descendant control whose parent exits zero, real addon load/close, then the full
ordinary foundation suite. The canary must produce an ASan heap-buffer-overflow write
report and a failing exit. A load failure, timeout, generic crash or zero exit cannot pass.
Stage-specific ASan log_path directories collect parent and descendant reports independently
of piped stderr. The descendant control must produce the expected report and demonstrate
that the normal stage gate rejects it even when the parent exits zero. Every real-stage
report is a failure; expected control reports never share a directory with real stages.
Only the deliberately faulty test-addon controls are expected to fail; every other command must
succeed. Canary sources/binaries are diagnostic-only and are never distributable inputs.
The macOS sandbox-exec denial diagnostic remains a separate ordinary workflow check.
Windows builds its existing denial harness in the isolated tree as required by the suite.

ASan runtime loading is an experiment, especially in an uninstrumented Node host.
Windows uses compiler-matched runtime DLL lookup in child PATH; macOS scopes
DYLD_INSERT_LIBRARIES to child processes. There is no elevation, execution-policy change,
signature removal, SIP change, sanitizer suppression file or fallback to an uninstrumented
suite. Runtime-loader or interceptor failures remain failures, not waived checks.

The lane checks **address errors only**: `detect_leaks=0:halt_on_error=1:abort_on_error=1`.
It does not qualify leaks, undefined behavior, races, OS handle ownership, uninstrumented
Node/V8 internals, cross-account isolation or real vendor clients. Leak/UB diagnostics need
separate supported-runtime controls. Existing ordinary resource-limit and lifecycle tests
remain unchanged. Passing Linux controls or compiling target code does not close N02W/N02M.

Each command captures at most 1 MiB per stream. ASan report collection permits at most
64 regular report files, 1 MiB each and 8 MiB total per stage; unexpected names/types,
changes during read and overflow fail closed. A 25-ms poll stops a running stage when
limits are observed; this is not an OS disk quota and writes can transiently exceed limits.
Only bounded collected report text is copied into retained top-level logs; raw report
directories are not uploaded. overflow/timeout is a failure. Compiler
commands have 120-second budgets, the suite 240 seconds, other commands 30 seconds; the
hosted job has a 12-minute outer limit. OS process termination/scheduling is not a hard
wall-clock guarantee. Hosted job teardown owns cleanup of descendant fixture processes;
manual interrupted runs may require inspection of their own temporary child processes.
Retained top-level logs and manifest include command arguments, exit/error, source hashes,
commit/dirty state, runtime and compiler paths/hashes/versions, actual OS/architecture,
pinned Node hash and instrumented binary hashes. Full environments, keys and user state
are not collected. CI uploads only top-level logs/manifest, not faulty binaries.

The [hosted observations](../../../docs/sdlc/native-memory-diagnostics/first-target-run.md)
preserve Windows successes, macOS SDK compile failures, and the later descendant
preload failure. The SDK wrapper correction passed compilation; the independently
observed explicit child preload remedy is now a diagnostic-only source candidate.
Existing native qualifications and failures are neither replaced nor explained by this
lane. Compiler alias spelling and resolved binary identity are retained separately.

The linked addon includes the real N03 `profiles.cc` implementation (and Windows bcrypt linkage) because foundation initialization exports profiles. Unix builds hide internal symbols while preserving explicit NAPI entrypoints. This lane still executes the N02 foundation fixtures only; linking N03 is not N03 ASan behavior qualification. Profile ASan fixtures remain a separate gate.
