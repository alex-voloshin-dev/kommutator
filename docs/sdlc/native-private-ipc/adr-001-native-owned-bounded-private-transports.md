# ADR 001: Native-owned bounded private transports

Status: accepted after internal and external round-four approval. Implements design
decisions I1–I4 in [the N04 design](tech-design.md). The parent cleared the merged N03
implementation prerequisite; N04 implementation and its qualification remain separate work.
See [the final review](review-design-4.md).

## Context

The approved parent N04 task requires native Windows pipes and macOS Unix sockets with
OS peer principal/PID and exact birth, protected endpoints, 256 connections, 64 pending
native operations, cancellation and no Node private internals. The existing Linux adapter
must remain unchanged. Current N03 keeps native directory objects in a private facade
WeakMap; passing a canonical string to a new transport would discard that verified authority.
The existing N02 process witness supplies exact birth but is not transport authentication.

A blocking accept/read per connection in Node's shared worker pool can starve unrelated
filesystem/crypto work. Conversely an unbounded completion callback queue moves memory
exhaustion onto the JS thread. Windows subsequent pipe instances require create-instance
access even though ordinary client handles must not request it. The parent threat boundary
excludes malicious same-account native code; Windows cannot distinguish server and client
processes merely because they use the same SID for different purposes.

## Decision

Keep all connected handles native-owned, with a narrow typed byte API and a borrowed peer
witness. A retained profile/daemon-lease capability bridge controls native-derived endpoint
names and checked cleanup. Add one private profile-access extraction under N04 integration
ownership; N05 consumes it without concurrently rewriting foundation/profile entrypoints.
Compile all addon translation units with hidden Unix visibility and preserve explicit NAPI
exports, including separate fault builds and memory-test builds.

Use a dedicated kqueue/IOCP reactor and two bounded control workers, a fixed completion
ring and a coalesced size-one TSFN wake. Readiness occupies bounded connection state;
actual admitted work, including unreaped cancelled operations, occupies the 64-slot budget.
Darwin uses nonblocking reads. A preallocated exactly-once closed promise is independent
of suppressed late data callbacks. Hard close/authority invalidation immediately disposes
idle/backpressured consumers' queues. Orderly EOF instead enters a bounded read-only drain:
preceding successful reads and valid replies to already-in-flight requests are processed
before final closed settlement, with no new request admission. An adapter acknowledgement
orders complete response settlement before terminal cleanup; a fixed 100-ms drain ceiling
never extends caller deadlines. Trailing incomplete frames explicitly fail unresolved
calls. OS-owned credits remain until reaped.
The TSFN is unreferenced when idle, referenced before first work dispatch, and kept referenced
by live resources, unsettled operations and undelivered/unreaped work. Final drain unreferences
it before ordinary environment cleanup; cleanup itself is not the trigger for unref. Windows scans idle overlapped pipes with PeekNamedPipe so
idle ReadFile operations cannot consume all credits. A 10-ms bounded scan is a qualification
tradeoff, not a reason to extend existing hook deadlines.

Before exposing application bytes, verify OS principal/PID, exact birth and expected server
identity, then exchange the bounded versioned native prelude specified in the design. The
prelude checks the live participant's self-observed birth/profile and one-use nonce echoes;
it is not a grant proof or a new source authority. The server sends a final bounded READY
only after confirmation validation and witness/generation rechecks; connect waits to receive
READY. Incremental parsing preserves application bytes coalesced after the final prelude.
Server READY submission is not proof of client receipt or application admission. Each
accepted peer has an immutable monotonic admission deadline starting at native accept
observation, including verification queueing and all prelude stages. Idle accept waiters
have separate cancellation/deadlines; expiration never releases unreaped OS resources. It does not modify active Linux framing.
Post-dispatch uncertainty and operation identities remain higher-layer responsibilities.
The framing adapter claims native-enforced exclusive frame ownership through the newline
and one deadline across chunks. After first chunk submission is attempted, any subsequent
failure, including a later chunk's queue refusal, taints/closes the stream before another
frame can start. Orderly EOF freezes outgoing frames but preserves the bounded incoming
response drain; EOF alone does not invalidate the stream's prior authenticated evidence. A successful individual chunk does not complete the enclosing frame.

Use an explicit protected Windows pipe DACL, remote rejection and an exclusive first
instance held for listener lifetime. That retained first instance is actively served,
disconnected and recycled after completion drain, not a never-served name anchor. Its
connection reservation remains charged for the listener lifetime; additional instances
reserve capacity before creation. First-client races and repeated reuse are target gates. **Interpret the parent restriction as client HANDLE
rights:** explicit client requested/granted access excludes generic write and the
append/create-instance bit. The current user's token still has the rights needed by the
server to create subsequent instances. This is an explicit clarification, not a claim of
same-SID process isolation. Other-principal denial and expected-server verification remain
mandatory. See [Microsoft's access-rights contract](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights).

## Alternatives considered

1. **Node net.Socket with a public fd handoff on macOS.** Public descriptor construction can
   transfer socket I/O to Node where supported and would reuse its mature backpressure.
   It still needs native peer acquisition and a carefully specified descriptor ownership
   transfer. It does not supply a public Windows named-pipe HANDLE adoption/peer-query
   equivalent, complicates lifecycle and cancellation parity, and would split the native
   owner required by the parent design. Rejected for N04; no `_handle` access is acceptable.
2. **One blocking libuv job per connection.** Simple platform code but 256 idle peers can
   consume the default worker pool long before the connection limit; cancellation is not
   guaranteed to release occupied threads. Rejected. Dedicated unbounded per-peer threads
   merely move the resource problem and are also rejected.
3. **One overlapped read per Windows connection, with IOCP.** Efficient and normally preferable,
   but it exceeds the parent's 64-pending-native-operation cap at 256 connections. Renaming
   those reads “subscriptions” would hide real outstanding operations. Raising that cap
   requires a new approved amendment, so the initial design selects bounded readiness scans.
4. **Default pipe DACL or generic client write.** Easier but permits broader access and the
   append/create-instance alias. Rejected. Removing create-instance rights from the same
   user SID altogether would prevent the server's later instances; a distinct privileged
   broker/token architecture is outside the approved per-user runtime scope.
5. **Return only PID/UID from the socket.** Simpler and no prelude, but insufficient to bind
   a live participant's exact birth across verification races. The chosen prelude plus
   observations provides explicit controls and fails unknown cases. It still does not
   claim security against malicious same-account native code or descriptor transfers.
6. **Adopt or unlink a stale endpoint on connection failure.** Improves apparent recovery
   but conflates transport failure with death/lease ownership. Rejected; N06 owns recovery
   and legacy migration, and N04 only cleans its own identity-checked created inode.

## Consequences

Native code and tests are larger than a Node-only transport, and the Windows poll costs
CPU and latency. Source review, positive/missing-instrumentation controls, actual target
execution, memory tests and second-account fixtures are required. API success means only
transport readiness or local byte submission, never session authority, durability or receipt.
Cancellation does not undo writes and cannot free OS-owned storage early. A blocked kernel
call may retain capacity and delay environment teardown; the result remains cleanup-pending.

N05 can work against documented profile/file seams without owning N04's shared integration
files. N11/N12 retain shared-source authentication; no runtime provisioning or source
admission is included. Approval of this ADR approves a design only, not any
native platform, vendor client or installation route.

Round-two review rejected leaving three contracts implicit: per-chunk write success did not
protect frame integrity; suppressed callbacks left idle consumers unaware of closure; and
unspecified TSFN references could cause premature exit or an exit deadlock. The design now
specifies each lifecycle transition and fresh-process/pressure controls. These are contract
revisions, not implementation or target evidence. See [round two](review-design-2.md).

Round-three internal review approved; external review found that unconditional
terminal-before-data cleanup could drop a valid final response. The revision distinguishes
orderly EOF from hard close, including Darwin EV_EOF with unread buffered bytes. It preserves
only prior receive data and responses matching pending calls, never admits queued/new
requests, and bounds stalled drainage. Delayed-JS-drain, truncation and revocation controls
are specified in the design. See [round three](review-design-3.md).
