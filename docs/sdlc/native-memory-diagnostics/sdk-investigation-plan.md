# Bounded SDK-discovery snapshot

Source candidate only; no third target run or claimed header fix.

The successful ordinary Mac run 47470428985/job145517407513 used source64d9d5b and
runner image macos-15-arm64 20261130.0572.1, matching the failed memory run's source/image.
Ordinary build source selects `CXX ?? c++` through PATH with the foundation directory as cwd;
its logs do not capture the inherited CXX or resolved command. Memory diagnostics use an
absolute Xcode driver and an isolated cwd. Both direct clang/clang++ header probes failed.
The cause is therefore still unknown; absence of sanitizer flags on those probes locates
this particular failure before ASan compilation or runtime interception.

The candidate snapshots read-only SDK/developer path, SDK version/build, selected SDK driver,
and the actual default compiler's invoked/resolved path and hash. An allowlist of seven
compiler-related environment variables records presence/length/hash only, not raw values
or the whole environment. Discovery failures or empty/malformed output abort the snapshot.

Ten commands are fixed: five discovery queries, then identical `-std=c++17 -v -fsyntax-only`
atomic-source probes through direct selected driver, default compiler and `xcrun --sdk macosx`
in isolated cwd; direct/default probes repeat from foundation cwd. Every result is retained
before validation. Ordinary nonzero compilation exits are evidence only; orchestration
errors, signals, timeout, overflow and invalid statuses stop the diagnostic. Command capture
is 64 KiB/stream, budget10 seconds/command and150 seconds aggregate with monotonic checks.

The selected-driver blocking check and ASan build/runtime gates remain after the snapshot.
A successful wrapper/default comparison cannot authorize fallback or qualify ASan. No SDK
switch, install, extra include path, persistent environment/security change or product
modification is introduced. xcrun's SDK selector applies only to the diagnostic invocation.
Source changes from concurrent N03 remain separate and must be preserved during integration.

Local helper controls passed17/17, zero skipped; syntax and diff checks passed. Independent
review is required before push and one exact-head hosted observation. The SDK mechanism is
a hypothesis until include-search/sysroot evidence establishes the actual difference.

References: [xcrun environment semantics](https://keith.github.io/xcode-man-pages/xcrun.1.html),
[CMake SDK discovery limitations](https://cmake.org/cmake/help/latest/variable/CMAKE_OSX_SYSROOT.html).
Documentation describes possible behavior; it does not establish this hosted failure's cause.
