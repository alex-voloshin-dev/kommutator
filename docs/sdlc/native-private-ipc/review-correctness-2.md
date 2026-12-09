---
type: review
target: "15c1e57"
iteration: 3
verdict: approve
findings: []
---

# N04 integrated correctness/API review, round 2

Reviewed the isolated candidate `be273bef6b35066e959cd01b0c1c97c6affb2bf6` against base
`a45d7f48527a2b1e845827d2be088490f979396a`. Scope: N04 native IPC bridge,
Windows and Darwin backends, prelude, framing, target fixtures, and build/test wiring.
This is a source-only review. I did not run the native addon, sanitizers, crash
reproductions, or target OS tests. `git diff --check` passed.

## Blocking finding

**Darwin pending connect is verified too early.** `socket_channel()` makes the Unix
socket nonblocking (`ipc-darwin.cc:46-56`). `connect_endpoint()` accepts `EINPROGRESS`
as a normal result (`ipc-darwin.cc:254-262`) and returns that channel without
checking a writable event or `SO_ERROR`. The connect worker's completion then calls
`verify(c, false)` immediately (`ipc.cc:1409-1413`), whose worker calls
`channel_peer()` and therefore `getpeereid` and `LOCAL_PEERPID`
(`ipc.cc:403-411`, `ipc-darwin.cc:283-290`). A valid but still pending local
connect can therefore fail peer verification instead of finishing within the
caller's existing deadline. The current successful-process fixture does not force
`EINPROGRESS`, so its pass cannot cover this branch. Preserve the one original
deadline and profile/lease fences while waiting for connection completion; no
fallback to unverified peer facts is acceptable.

## Prior findings disposition

All nine major issues from `review-implementation-1.md` have corresponding source
changes at this head:

1. Recheck atomically retains a non-null peer before queuing its worker
   (`ipc.cc:1199-1212`).
2. Control worker dispatch rejects stopped/closed, cancelled, expired and invalid
   authority before entering its backend (`ipc.cc:312-343`).
3. Authentication quota is held through JS publication, or until reaping after
   closure (`ipc.cc:523-525`, `ipc.cc:942-945`).
4. JS completion checks cancellation, deadline and hard closure both before and
   after conversion (`ipc.cc:887-949`).
5. Readiness and EOF callbacks revalidate profile and lease before invocation
   (`ipc.cc:966-980`).
6. Connection/listener reservations remain until terminal registry removal;
   insertion failure is explicit (`ipc.cc:707-719`, `ipc.cc:1417-1430`,
   `ipc.cc:1457-1472`).
7. JS observes atomic readiness, without inspecting reactor-owned read-ahead
   storage (`ipc.cc:1250-1253`, `ipc.cc:1377`).
8. Darwin rejects a populated ACL and accepts only the validated absent/empty
   outcomes; target fixtures distinguish them (`ipc-darwin.cc:78-127`,
   `test/ipc-darwin-fixture.cc`). Target execution remains necessary.
9. Live transitions use compare-and-exchange; hard closure remains irreversible
   (`ipc.cc:312-319`, `ipc.cc:427-428`, `ipc.cc:454-455`,
   `ipc.cc:550-555`, `ipc.cc:721-727`).

The follow-up control-result ownership fix retains `control_busy` until both JS
result consumption and worker completion (`ipc.cc:952-958`, `ipc.cc:1212-1222`).
Shutdown waits for the stop wake before destroying the platform reactor
(`ipc.cc:245-264`, `ipc.cc:737-748`). These are source conclusions, not a claim
that concurrent execution or target memory behavior has been qualified.

## Coverage and limits

The target prelude fixture uses the ordinary production addon, requires a positive
raw connection witness, bounds malformed-peer closure before its admission
deadline, and aggregates cleanup errors without replacing the original failure
(`test/ipc-prelude-child.mjs`; `test/ipc-prelude.test.mjs`). Its skip predicate
excludes Linux only. The target workflow invokes Windows/Darwin fixtures,
multiprocess tests and the prelude matrix. The fixture does not force a pending
Darwin client connect, and source review cannot establish actual Windows/macOS
runtime success, DACL enforcement, sanitizer results, or crash freedom.

The Linux synthetic backend is not evidence for target OS behavior. N04 remains
dormant, without daemon/client activation. No release or deployment was attempted.

## Follow-up: Darwin pending connect, `73d164b` (2026-12-06)

**Verdict: changes for the claimed test witness; source fix approved within this
scope.** This is a static review of follow-up commits `f4fb9b3` and `73d164b`.
No native execution was performed.

The source now marks Darwin `EINPROGRESS` as pending and checks `SO_ERROR` only
after the reactor reports write/EOF readiness (`ipc-darwin.cc:176-185,266-275`).
The common reactor withholds `verify()` and all prelude processing until that
check completes (`ipc.cc:1426-1436,720-735`). Pending connection state stays on
the reactor thread. The original `initial` deadline and cancellation are checked
before the pending-state return (`ipc.cc:499-525`), and closure cancels and retires
the owned socket. A failed or exceptional completion closes only its connection;
the pending-event branch skips normal EOF/readable publication. Windows and the
Linux control backend return immediate completion and preserve their earlier path.

**Remaining test finding, major qualification gap:**
`test/ipc-darwin-fixture.cc:193-219` permits `connect_result(..., false)` to be
either `complete` or `pending`, runs the writable/SO_ERROR success branch only
conditionally, then emits the unconditional marker “nonblocking connect waits
for writable SO_ERROR before peer verification.” A normal successful Unix connect
can take the immediate branch, so this marker does not prove the previously
broken `EINPROGRESS` → writable → successful peer-verification path executed.
The invalid descriptor control covers pending rejection, not successful pending
completion. The synthetic backend always returns `complete`, so its common tests
do not cover this transition either. Add a deterministic pending-success control
with a positive state/ordering witness; retain the real Darwin fixture as target
evidence and distinguish immediate from observed pending results. Do not treat
the marker as proof of the pending branch until that control passes.

## Final scoped follow-up: unified Darwin completion, `15c1e57` (2026-12-06)

**Verdict: approve, source/static only.** The `73d164b` test-witness finding is
resolved by making every successful Darwin `connect()` result enter the same
`connecting` state (`ipc-darwin.cc:266-275`). The production reactor receives
`pending` from `connect_result(channel, false)`, registers write interest, and
only calls `verify()` after writable/EOF observation and a successful `SO_ERROR`
query (`ipc.cc:720-735,1427-1436`; `ipc-darwin.cc:176-185`). A failed query or
connection error closes that connection. The pending event cannot be passed
through the ordinary readable/EOF publication branch. The existing initial
deadline and cancellation checks run before `connection_step()` returns for a
pending connection (`ipc.cc:499-525`); no new deadline is created.

The Darwin fixture now requires `pending` before readiness, observes a
writable/EOF event, requires `complete` afterward, and queries the peer only
then (`test/ipc-darwin-fixture.cc:193-219`). Its marker therefore witnesses
the production Darwin backend's pending-to-complete transition for both
immediate and asynchronous syscall outcomes. The fixture exercises the backend
directly; common reactor ordering was checked from source. It does not establish
that the kernel returned `EINPROGRESS`
on that particular run; the two outcomes intentionally share one path. The
negative invalid-descriptor control remains fail closed.

The admission-expiry fixture gives target handshakes 1000 ms to reach the
positive unpublished-connection witness, then withholds JS publication for
1100 ms and still requires rejection (`test/ipc-regression-child.mjs:44-121`).
Its bounded phase snapshots and settlement diagnostics remain intact. This
fixture adjustment does not change production deadlines or tests of other
control cases. Actual Darwin execution, target memory behavior and native
support claims remain separate qualification gates.
