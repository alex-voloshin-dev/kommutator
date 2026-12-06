---
type: review
target: "be273bef6b35066e959cd01b0c1c97c6affb2bf6"
iteration: 2
verdict: changes
findings:
  - severity: major
    location: "native/platform-foundation/src/ipc-darwin.cc:254"
    issue: "A nonblocking client connect that returns EINPROGRESS is treated as an established channel and peer verification runs before connection completion."
    suggestion: "Keep the pending connect owned by the reactor until writability and SO_ERROR establish success, under the original admission deadline; then query peer facts and begin the prelude. Add a target control for the pending-connect branch."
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
