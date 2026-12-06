# Implementation review one disposition

Initial reviewed head: `cb58a844613c102ebd950f227d857d82b692fa67`.
Decision: changes. The original workspace gates passed but do not invalidate the
verified concurrency findings. See [the review](review-implementation-1.md).

## Common implementation changes

1. Recheck retains and validates a non-null peer snapshot before queueing. Its job
   owns the snapshot; retirement cannot make the worker dereference null.
2. Worker dispatch checks owner state, profile/lease generation, cancellation and
   immutable deadline before entering the backend. Logical recheck timeout may
   settle while job ownership and credits remain retained until worker completion.
3. Client and server authentication credits remain held through JS publication.
   Unpublished connections retain their original admission deadline.
4. Completion publication checks cancellation/deadline before conversion and again
   after allocation. Failed late reads return temporary copy credits; data-operation
   cancellation/expiry closes the stream. A completed write can have committed even
   when its delayed JS result rejects.
5. Readiness/EOF callbacks check current profile and lease authority immediately
   before delivery. A closed generation cannot gain authority from a queued event.
6. Registry credits remain held until terminal delivery and registry removal.
   Insertions check success explicitly; accepted channels obtain a registry slot
   before worker preparation. A retained Windows first-instance generation cannot
   be prepared again while its retired predecessor occupies a registry slot.
7. Publication consults atomic readiness only, never the reactor-owned read-ahead
   vector. This is an ownership correction; deterministic tests and ASan do not
   prove absence of C++ data races.
8. The Darwin ACL repair is supplied by a separate scoped change and requires target
   execution; its status must not be inferred from these Linux controls.
9. All authenticating/open/draining transitions use compare-and-exchange. Closed is
   irreversible and the original terminal reason is preserved. Repeated EOF reads
   do not extend the original drain deadline.

Final unreachable Connection destruction refunds remaining facade reservations.
They remain charged through live JS ownership and are not refunded at logical close.
This is a logical native/serialized-byte ledger, not an exact V8 heap/RSS bound.

## Evidence

Test-only controls are compiled solely into the separately named fault addon.
Production IPC exports are checked to contain only `connect` and `listen`.
The Linux backend is synthetic; Mac/Windows builds use actual native backends.

The instrumented original source reproduced nine scenarios: admission credit loss,
admission expiry published as success, completed-write cancellation and expiry
published as success, invalidated readiness delivery, premature registry admission,
recheck retirement SIGSEGV, closed-state resurrection and expired worker entry.
Slot and EOF children emitted positive assertion witnesses before requiring timeout;
they are failures, not normal-exit passes. Auth setup was refined to sequence native
handshakes while withholding all JS publication, avoiding unrelated control pressure.
Original unsuccessful fixture attempts remain in private logs.

The first repaired aggregate passed 110 tests with one Windows-only skip. A later
13-child regression run also passed, adding 256 connections, 32 MiB/2 MiB byte-credit
recovery and 48 retained completion/data slots. A subsequent standalone control
passed eight queued jobs with both workers paused, cancellation/expiry before entry,
credit recovery and a fresh live recheck. These normal-exit controls use unchanged
production limits. The final integrated candidate still needs its exact-head run.

Target execution, target memory qualification and the broader malformed-prelude,
process-denial and foreign-account matrix remain explicit gates. This revision is
not a completed N04 or native support claim.

## Follow-up checks

The full native rerun on `c4a82fc` reported 112 passes, one skip and one failure.
The child launched in `lease-close` mode exited with SIGSEGV. The log omitted its
stdout on signal failure, so the available evidence does not identify the phase
that crashed. A static review did not establish the cause. The test assertion now
includes both child output streams when a signal terminates the process.

Review also found that a logical recheck timeout or cancellation could release the
admission guard while its worker still owned the query. The two instrumented baseline
controls showed premature readmission. On `a02bc9d`, native build and typecheck
passed and both controls verified that the next recheck waits for worker completion
and JavaScript result consumption. This correction has no established connection
to the `lease-close` crash.

The framing suite now exercises global queue saturation during EOF drainage.
It checks bounded timeout, absence of a false success, and capacity recovery.
The ordinary native build and target test job now include the standalone Darwin
socket fixture. Linux skips that fixture. Darwin SDK compilation and execution
remain outstanding, as does target memory qualification.

## Shutdown crash attribution and correction

The retained kernel journal recorded a null dereference on the Node main thread.
The instruction context matches the async environment cleanup hook in a later
ordinary build with unchanged hook source. This comparison identifies the
transport wake call. The original executable and an unwind are unavailable.
The hook announced shutdown before waking the reactor. The reactor could observe
shutdown and destroy the transport while the hook was still about to use it.
This race belongs to environment shutdown. Lease revocation is the test scenario
in which it was observed.

Commit `9a44d67` keeps the transport alive until the shutdown wake returns. It
synchronizes stop publication with waiting workers and leaves transport teardown
on the reactor thread. Independent source review approved the correction.
The ordinary Linux native suite passed 116 tests, including `lease-close` and
worker environment cleanup. The Windows and Darwin fixture wrappers were skipped
on Linux. The successful native run does not quantify the remaining target risk.

Workspace build and typecheck passed. The ordered workspace test stopped in the
hub after two unchanged migration tests exceeded their five-second Vitest budget.
Both passed in a focused single-worker run with the original budget. The full
failure remains unexplained. Later packages and the packaging check did not run
in that ordered gate. No timeout or durability setting changed.

The native IPC implementation is absent from main `86c8d8c` and from the draft
Linux x64 release candidate `4bf3838`. This shutdown defect blocks qualification
of native IPC independently of the Linux release. The draft release uses an
older base and still needs qualification of the source, catalogs and assets
chosen for publication.
