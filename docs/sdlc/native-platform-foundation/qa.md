# Native platform foundation — independent QA

Date: 2026-12-04. Scope: standalone process witnesses and lifetime leases only.
Verdict: Linux control qualification passes; native Windows/macOS execution remains a gate.
This is not approval of production native integration or a support announcement.

## Source and method

Reviewed the implementation, Node-API wrapper/build inputs, fixtures and native CI matrix
in the isolated `kommutator-native-foundation` worktree. Base HEAD:
`9711c9460fe6af8f6888cfeaaa34d6e9a381a837`; native changes were uncommitted.
Tested C++ source SHA-256:
`e3903fda5b05756cdd23500938eb145c9763f78d4e3465ea7f5d1fe6f5b00201`.
Final test file SHA-256:
`c7ec3a522f4ed80635f4312857933cbc43915883af83a8a5ff457c74c5268f35`.

Read the Agentic Forge QA role, engineering standards and detected JavaScript stack pack.
Used the pinned toolchain PATH ending in `bin-node26-pnpm12` (Node 26.13.0).
No production implementation, service, configuration or queue was changed by QA.

## Executed checks

Commands, from the worktree root, in order:

```sh
node native/platform-foundation/build.mjs
node --test native/platform-foundation/test/foundation.test.mjs
# After adding three behavioral tests:
node --test native/platform-foundation/test/foundation.test.mjs
```

| Check | Observed result |
|---|---|
| Linux C++17 build, warnings as errors | Passed |
| Original focused tests | 12 passed, 0 failed |
| Extended focused tests | 15 passed, 0 failed; 488.46751 ms reported total |
| Full workspace build/typecheck/test and packaging | Not run by QA; owned by maintainer |
| Windows x64/MSVC and macOS ARM64 | Not run locally; required hosted matrix pending |

No failing run occurred during this independent QA pass. This does not erase the
engineer's earlier fixture failure or findings from earlier reviews. The supplied handoff
records an initial 9/10 result caused by `rmSync` against an empty directory (fixture later
corrected), and the repaired Windows volume-root validation, Linux zombie classification
and native resource/error-handling issues. QA did not execute those earlier revisions.

## Tests added

1. One hundred rejected same-profile contenders must continue returning `lease-busy`,
   preserve the live owner's lock and leave capacity available after explicit release.
   This catches resource/counter leaks on failed acquisition, without depending on internals.
2. A separate runtime with `--expose-gc` abandons a lease and process witnesses, runs bounded
   forced collections, and proves subsequent acquisition and process observation work.
   Recovered lease identity must match the original file. This tests finalizers as backup
   cleanup, not a timing guarantee for normal garbage collection.
3. POSIX acquisition of 64 different private profiles reaches the declared lease limit.
   The next attempt must fail before creating a lock file; explicit close restores a slot.

Existing checks cover exact/stable birth observations, idempotent close, invalid receiver
and argument rejection, missing process non-adoption, observed child termination,
same-process and child contention, crash release retaining file identity, read-only identity,
256-witness capacity, private Unicode/space paths, unsafe file/directory/hardlink rejection,
POSIX symlink/permission rejection and an established unreaped Linux zombie.

## Platform review and remaining gates

- Windows build uses C++17, `/EHsc`, `/W4 /WX`, explicit Node-API version and verified
  pinned headers/import library. Native execution must still prove MSVC compilation,
  ACL construction and denial behavior, reparse rejection, retained handle exclusion,
  exact FILETIME birth and inaccessible-process `unknown`. Source inspection is not
  evidence these calls succeed on the target OS.
- Windows PID 4 denial is a host-dependent integration assumption: a CI failure must retain
  its actual result and token/environment context, not be converted silently into success.
- Windows lease-limit coverage is still missing: the new 64-profile test is POSIX-only.
  A native fixture should batch protected ACL creation rather than start 64 PowerShell
  processes. The common repeated-failure and GC tests do run on Windows.
- macOS compilation and `proc_pidinfo`/boot UUID behavior remain pending. POSIX locking,
  finalizer and capacity tests are enabled there; Linux results do not establish macOS
  process access-denial or PID-reuse behavior.
- Tests do not force real PID reuse, OS handle allocation failure, Node-API allocation
  failure, concurrent cross-user path attacks, Windows leaf reparse variants, or macOS
  permission-denied process observation. These are explicit coverage limits.
- The child fixture's startup race reports an early exit without including captured stderr;
  hosted failures may require collecting that stream for attribution. No failure was observed.
- Full profile filesystem protection, private IPC, vendor owner binding, daemon singleton
  integration, packaging and real CLI/Desktop conversations are outside this slice.
  Native CI cannot replace those acceptance checks.

## Maintainer workspace gate and first hosted execution

Ordered local `pnpm -r build` and `pnpm -r typecheck` passed. The following
`pnpm -r test` failed in unchanged agentd tests: 357 passed / 2 failed, both Vitest
5,000 ms deadlines (`registry-migration` schema-2 upgrade and `daemon-core` trailing-wake
restoration). Later packages did not run. Sequential focused repeats passed one selected
test each; they do not identify the original delayed phase. No timeout was changed.

Hosted full Linux release checks on `bc425c742fdcb2faf797b1288ce6a1a9c92b4c9f`
passed for branch 47458301869 and PR 47458325761, including packaging/synthetic clients.
This does not explain the local failures. The standalone addon is outside the production
workspace and is exercised by a separate matrix.

Native matrix runs 47458301923 and 47458325618 compiled on all three targets, but failed
in test preparation on Windows and assertions on macOS. Windows `Set-Acl` could not load
its PowerShell module, so affected lease cases did not reach the addon. macOS used a
private per-user temporary directory where the fixture assumed a public directory; an
unexpectedly acquired lease was not closed, affecting the later capacity test. These
failures require fixture correction and fresh target execution, not relaxed privacy checks.

### Fixture correction review

The Windows fixture now sets ACLs directly through .NET, uses the correct `$env:` syntax,
and constructs a fresh security descriptor per directory. A controlled Windows diagnostic
first exposed that reusing a DirectorySecurity object clears modification state after
assignment; the corrected fixture verified 65 private and 65 deliberately public directories
and cleaned its own temporary files. No execution policy was changed. The macOS assertion
now uses a disposable explicitly public directory and closes any unexpectedly accepted
lease before failing. Capacity coverage also runs on Windows through batched ACL setup.

Independent QA approved the fixture diff and observed 15/15 Linux tests. External review
approved with no findings. C++ implementation remains unchanged. Hosted target re-execution
is still required; these local fixture checks do not certify the Windows addon.

### Isolated sanitizer checks and second native attempt

GCC 13 UBSan (`halt_on_error`) and ASan with leak detection disabled each built the addon
and passed 15/15 Linux tests in separate private copies, without changing worktree dist.
LeakSanitizer-enabled execution failed 14/15 with a 24-byte OpenSSL compression allocation;
an empty pinned Node process without the addon reproduced the same allocation report.
Leak qualification is therefore not green; the demonstrated host baseline is retained.
These are Linux diagnostics, not target-platform or production acceptance.

On `ba8bc1bbd5a863552d20f50e9424a947a351b7fd`, native branch run 47459024228 passed
macOS ARM64 and Linux x64. Windows lease cases passed, but the PID-4 denial assumption
failed: that runner returned a live System-process witness with an exact birth instead of
unknown. A privileged runner can observe this process; a controlled denied-process fixture
is required before claiming the negative boundary. The check was not relaxed to accept
arbitrary outcomes or silently skipped.

### Controlled Windows denied-process fixture

The PID-4 assumption was replaced by a disposable process that sets only its own protected
process DACL to deny query/synchronize opens, verifies `ERROR_ACCESS_DENIED` through a new
handle before readiness, then waits for stdin shutdown. The parent verifies the reported
PID, strictly requires two `unknown/null` observations and retains its spawn handle for
bounded cleanup. Independent security and external review approved without findings.
A local Windows parent independently observed access-denied and clean child exit; the
ordinary Windows token differed from the privileged CI runner. Linux focused tests remained
15/15. The fixture does not change execution policy, privileges or persistent ACLs.
Fresh hosted Windows execution remains the final check of this correction.

### Privileged-runner diagnosis and isolated-token test execution

The diagnostic run 47459932417 observed `dacl=exact-protected-deny` with enabled
`SeDebugPrivilege` attributes `0x00000002` and a successful open. Windows documents that
[enabled SeDebugPrivilege bypasses the process security descriptor](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-openprocess).
The fixture failure therefore cannot qualify an access-denied outcome under that token.

A test-only launcher now deletes that privilege from a new restricted token, verifies
its absence and that source-token attributes remain unchanged, then starts pinned Node
suspended and assigns a private kill-on-close job before resuming. No privilege is enabled,
no account is created and no production process/token or execution policy is modified.
Native child cleanup and output/time bounds fail closed. This is restricted-admin-token
coverage, not ordinary-user or real-client qualification.

Independent security and QA source reviews approved. Private Linux bootstrap controls
(pinned Node, only platform guard adapted) ran all 15 tests with exit 0 and deliberate
assertion-failure/timeout controls with exit 1. These validate test result propagation,
not Windows token/job behavior. External final review and actual hosted Windows execution
were pending at this checkpoint. Earlier failures remain part of the record.

## Windows launcher diagnostic follow-up

The restricted-token launcher failed before child execution in hosted runs 47460527603
and 47460531946 because its Node resolver combined two PATH matches. Selecting the first
application resolved that fixture defect; it did not qualify the denial test. Runs
47460890966 and 47460895693 then reported `CreateProcessWithTokenW` error 5.

Run 47461705736 (PR companion 47461712253) preserved the original failure and added
controls: original primary token, unchanged copy and SeDebug-removed copy all returned
error 5. Both inspected token types were primary; SeImpersonatePrivilege was enabled;
the same absolute Node executable was readable and its version check had already run
in the source context. These facts do not establish why alternate-token creation fails,
but do not isolate the failure to SeDebug removal. No privileges or OS policy were changed.

A separate disposable PowerShell/C# diagnostic now verifies temporary synchronous thread
impersonation. It saves and verifies restoration of the prior thread context, verifies
SeDebug is absent from the effective token, requires fresh OpenProcess error 5 against
its own deny-DACL process, and verifies the primary token is unchanged. Unverifiable
restoration terminates the disposable process. Independent security source review approved.
Local Windows execution passed where the original token already lacked SeDebug; hosted
execution with enabled SeDebug remains pending. The original failing qualification step
is retained. This diagnostic is not addon, ordinary-user or full native qualification.

No JavaScript or Node-API callbacks execute under impersonation. A later addon diagnostic
must preserve this boundary; wrapping exported JS methods in an impersonating callback
would allow inherited property setters to execute under that context and was rejected
before implementation.

### Scoped native denial harness candidate

Hosted run 47462995248 passed the disposable C# thread-token diagnostic with the
privileged runner. The original alternate-token process launcher still failed; its root
cause remains unknown. Earlier controlled-fixture run 47459489676 also failed before
this mechanism was introduced. No successful diagnostic erases these gate failures.

The candidate replaces the unsuitable launcher qualification path with the ordinary full
Windows test suite and one separate native denial executable. `src/process.h` contains
the byte-for-byte extracted `Observation`, process observation helpers and `Process`
implementation used by both the addon and executable; production exports do not change.
The fixture target is a separate owned PowerShell process with a verified protected deny
DACL. It no longer incorrectly assumes its privileged self-open must be denied.

The executable independently requires fresh `OpenProcess` error 5 under a copied token
without SeDebug, then invokes the exact native `Process::initialize` and two `snapshot`
calls. It captures only C++ observations while impersonating: no JS, Node-API, callbacks,
logging or serialization occur in that scope. It restores and verifies the exact prior
thread token (or absence), verifies the primary token identity and privilege bytes are
unchanged, closes resources, and only then emits JSON. Unverifiable restoration terminates
the executable. The JS test strictly asserts the denial proof and two `unknown/null`
snapshots; other ordinary addon tests continue to exercise the exported wrappers.

Local candidate validation: pinned Linux native build and all 15 control tests passed;
the extracted OS implementation was checked byte-for-byte against the committed source;
`git diff --check` passed. No Windows compiler is installed at the checked local Visual
Studio location, so the new executable has NOT been compiled or exercised on Windows yet.
Independent security/correctness review and full hosted target execution are required
before acceptance. This is a restricted effective-thread access-denial test, not proof
of ordinary-user deployment, IPC authorization or native CLI integration. The historical
launcher and diagnostic files remain evidence; no privilege/policy changes or production
token APIs were introduced.

### Independent QA of scoped native denial harness

Reviewed the candidate diff against `ebca8f9`, including `process.h`, the separate console
executable, fixture readiness, build wiring and Windows workflow. Independently reconstructed
the extracted process block from the old source: its contents match exactly, with only the
necessary surrounding Windows preprocessor branch added. The addon and denial executable
include that same implementation; the executable does not substitute a mock Process.

The ordinary Windows JavaScript suite remains enabled. Only its denied-process case uses
the isolated native executable; ordinary exported wrappers still cover live/dead witnesses,
receiver validation, leases, capacity and cleanup. The denial case requires fresh access
denied, two unknown/null observations, verified restoration and an unchanged primary token.
The restricted scope contains native calls and C++ state only; output occurs after restoration.

Independent commands, with pinned Node 26.13.0, completed successfully:

```sh
node native/platform-foundation/build.mjs
node --test native/platform-foundation/test/foundation.test.mjs
git diff --check
```

Result: Linux build passed; 15 tests passed, zero failed/skipped, reported duration
586.337589 ms. No new defect was found by this source review or Linux control. QA changed
only this report; no test/source modification or broad workspace build was performed.
Additional Linux assertions would not exercise the new Windows token boundary, so none
were added merely to mirror the implementation. Useful future Windows hardening is a
negative harness control against an owned accessible process, requiring nonzero exit and
no success JSON; this is not claimed as executed here.

The new executable has not been compiled by MSVC or exercised on Windows by this QA pass.
Actual hosted Windows build and denial execution remain required. Linux success neither
validates token semantics nor explains the earlier alternate-token launcher failures.

## Hosted execution of the isolated native denial fixture

On source `4b7727a6ce84a8c6d97598620e519a2f7ad261c1`, native matrix runs
47463703687 and 47463709807 both passed: Windows x64 16/16, macOS ARM64 14/14,
Linux x64 15/15, with zero skips. All used Node 26.13.0. The Windows build compiled
both the addon and separate test executable with MSVC; the disposable C# diagnostic
and the strict native denial fixture passed. Ordinary addon boundary tests also ran.
Full release-check runs 47463703582 and 47463709831 and secret scans 47463703651
and 47463709823 passed. This qualifies the dormant common N02 source increment.

Earlier alternate-token creation failures remain unexplained; the tested replacement
mechanism does not retroactively make those runs pass. Complete target qualification still
requires remaining ordinary-user/cross-user and supported memory checks; macOS controlled
access-denial coverage is not established by its 14 tests. No native IPC, profile activation,
installation or vendor CLI/Desktop session is qualified by this matrix.
