# Fixed SDK compiler invocation

Hosted run 47471712950 at 76a5bb2 completed all ten SDK comparison commands.
Direct Xcode clang++ failed the atomic header probe in both working directories;
/usr/bin/c++ and xcrun --sdk macosx clang++ succeeded. Verbose compiler output
showed SDK isysroot and libc++ include discovery only in the successful invocations.
This establishes an invocation-dependent SDK discovery failure for this probe, not
a native memory qualification or an explanation of other historical failures.

The diagnostic now selects `/usr/bin/xcrun --sdk macosx clang++` unconditionally
for its version, selected header control, resource discovery and instrumented builds.
Underlying compiler discovery uses the same explicit SDK; its path/hash and the
wrapper path/hash/argv are retained, together with SDK path/version/build and
resource directory/runtime hash. Repeated compiler discovery must agree. Direct,
ordinary and cwd comparisons remain bounded observations, never fallback choices.
No SDK installation, extra include directory, environment policy or production binary
changes are introduced. Existing command/report/deadline bounds remain unchanged.

Local controls: 23/23 passed, zero skips; run.mjs syntax and git diff whitespace checks
passed. Controls exercise actual command construction for header/resource/build,
inherited environment preservation, and single-attempt propagation of compiler failure.
This is diagnostic-only targeted validation; no full workspace qualification was run.
Independent review/QA and one actual target qualification remain required before merge.
Previous hosted macOS failures and Windows successes remain in first-target-run.md.
The separate N03 profiles source-list change is not included in this delta.

## Independent source gate

Internal review and independent QA approved this delta, with 23/23 controls passing
and zero skips. External review approved with no findings; the private retained log is
`native-memory-sdk-fix-external.log`. This approval covers the diagnostic invocation
change, not a completed native ASan qualification. The selected SDK wrapper is fixed,
not a recovery fallback. N03 private-profile source integration remains separate and
is not covered by this candidate's native-memory experiment.
