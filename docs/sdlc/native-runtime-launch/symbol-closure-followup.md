# macOS hidden-control addon source closure

Status: source-closure fix passed hosted macOS verification. No local native
crash, fault, denial, saturation or sanitizer diagnostic was run.

At exact source `e5560ac37a5c492ce498ef53fdd5f3a741374d5c`, GitHub Actions
run `47712987575`, macOS ARM64 job `146282763238`, failed in the unchanged
`Diagnose Darwin addon symbol binding (not qualification)` step. The ordinary
production/testing addon variants passed both load orders and both control
actions. The hidden-control variants exported the expected two N-API symbols,
then the first child exited with `SIGSEGV`; no child phase output was retained.
Windows and Ubuntu native jobs passed. This red result is not overwritten by
their success.

Static inspection found that `diagnose-symbol-binding.mjs` compiled
`foundation.cc`, which now calls `initialize_runtime_read`, but omitted the new
`runtime-read.cc` and `runtime-selection-parser.cc`. The Darwin bundle uses
`-undefined dynamic_lookup`, so link success did not prove the initializer
was resolved inside the addon. The Windows/macOS memory diagnostic builders
had the same stale manual source closure. This was a strong cause hypothesis;
the original child retained no phase output, so its exact crash instruction
remains unobserved.

All addon variants now import one side-effect-free `addon-sources.mjs` list.
The memory runner includes the list in its isolated copy and source hashes.
The symbol diagnostic reads `nm -u` before spawning a child and rejects an
unresolved N05 initializer or parser symbol. It still runs both load orders
and both controls; no diagnostic outcome, timeout or production gate was
weakened.

Independent static correctness/security review and QA approved this scoped
fix for hosted verification; the external code lens approved with no findings.
Local Node 26 normal addon build and facade typecheck passed, safe selection
tests passed 7/7, and ordered workspace build/typecheck/test passed 1,132/1,132.
Static manifest/path/syntax checks passed. The original macOS crash was not
reproduced locally. At exact source `37af0410824fc350e7a70bba18474b4963123d33`, all five PR checks
passed: macOS native job `146285435328`, Windows native job `146285435429`,
Ubuntu native, Linux release checks, and secret scan. The macOS job completed
the previously failing hidden-control production/testing load orders and both
actions; its dedicated selection-read suite passed 7/7. Windows also passed
that suite 7/7. The matched source-closure correction and target outcome
strongly support the omitted-translation-unit explanation, while the exact
instruction of the old `SIGSEGV` remains unobserved. The opt-in Windows/macOS
memory diagnostic jobs and production runtime launch gates remain open.
