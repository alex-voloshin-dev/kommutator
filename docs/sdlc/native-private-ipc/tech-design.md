---
type: tech-design
feature: native-private-ipc
status: draft
review_decision: proceed
date: 2026-12-05
decisions:
  - "I1: Native-owned transports expose bounded byte operations and verified peer evidence, never OS handles."
  - "I2: One dedicated reactor and bounded control workers avoid the shared libuv worker pool."
  - "I3: Profile and daemon-lease capabilities delimit endpoint authority; connection epochs fence late completion."
  - "I4: Client pipe handles exclude instance-creation rights; the same-account threat boundary remains explicit."
components:
  - Native IPC capability bridge and Node-API facade
  - Darwin kqueue socket reactor and Windows IOCP pipe reactor
  - Peer verification and connection prelude
  - Dormant native framing adapter and target fixtures
risks:
  - "R1: Native peer and cancellation behavior requires target execution, including PID replacement and second-account cases."
  - "R2: Windows readiness polling trades latency for a strict pending-operation bound; qualification must retain hook deadlines."
  - "R3: Kernel calls cannot promise hard wall-clock cancellation; unreaped work remains charged and uncertain."
  - "R4: Native transport identity is not conversation or shared-source authority; later admission gates remain mandatory."
  - "R5: macOS path length and inherited ACL restrictions can refuse ordinary locations; no unverified fallback is permitted."
---

# N04 native private IPC

## Status, inputs and scope

This design passed independent internal and external round-four review with no findings;
see [the final review](review-design-4.md). It is ready for N04 implementation planning,
not production activation or a native support claim.
The parent [PRD](../desktop-platform-clients/prd.md) was reloaded with the AF handoff tool
on 2026-12-04 and returned `ready: true`. There is no feature-local PRD. The assigned
scope is [parent plan N04](../desktop-platform-clients/plan.md#n04--bounded-native-private-ipc-and-peer-evidence),
read alongside the parent technical design, [N03](../native-private-profiles/tech-design.md),
[DESIGN §19](../../DESIGN.md#19-implementation-decisions-and-open-questions), PROTOCOL,
MVP acceptance, architecture map and roadmap. Reviewed design source basis is `b624983`;
docs delivery was fast-forwarded onto merged N03 base `8ddde3b` without changing the reviewed
transport contract. The parent has cleared the N03 implementation prerequisite following
its merged [bounded foundation qualification](../native-safe-acl/qualification.md). Remaining
second-account, memory-behavior and vendor gates in that record are not declared closed.
N04 remains dormant until the later lifecycle/admission integration is reviewed.

Prior decisions: [protocol boundaries](../../knowledge/protocol-and-boundaries.md) separate
transport identity from conversation identity and receipts; [Windows/WSL isolation](../../knowledge/windows-wsl-daemon-isolation.md)
forbids cross-environment fallback; [vendor evidence gates](../../knowledge/vendor-evidence-gates.md)
forbid replacing native application evidence with synthetic transport tests.

N04 provides Mac sockets and Windows pipes, endpoint ownership, native peer facts, bounded
bytes and cancellation. It does not provision or launch a runtime (N05), recover a singleton
or migrate a legacy socket (N06), authorize a conversation (later binding integration), or
activate shared-source grants/challenges (N11/N12). Existing Linux/WSL Node transport and
its public entrypoints remain unchanged. No native hub or network listener is added.

The security boundary remains another unprivileged OS principal, unsafe profile paths and
malformed local input. Malicious same-account native code, privileged administrators,
process injection and arbitrary duplicate addon loading are outside the existing N03
boundary. Same-account callers still require higher-layer session/grant authority; being
outside this OS isolation boundary never grants source authority.

## Ownership and exact file boundaries

| File to add or extend in implementation | Owner and responsibility |
| --- | --- |
| `native/platform-foundation/src/ipc-types.ts` | N04 public readonly byte/peer/error types; no runtime activation |
| `src/ipc-core.ts`, `src/ipc.ts` in that directory | N04 typed facade and production `./ipc` export; no JSON RPC handlers |
| `src/profile-access.ts` in that directory | N04 one-time extraction of the existing private profile WeakMap, construction token and checked accessor; no package export |
| `src/profiles-core.ts`, `src/profiles.ts` | N04 owns only that extraction and existing facade compatibility; existing profile API and close behavior remain tested |
| `src/profile-authority.h` and bridge definitions in `src/profiles.cc` | N04 single integration change exposing C++ opaque retained profile/lease capabilities to sibling translation units |
| `src/ipc.cc`, `src/ipc-reactor.h`, `src/ipc-darwin.cc`, `src/ipc-windows.cc` | N04 Node-API wrappers, common state/budgets, platform I/O |
| `src/peer-process.h`, `src/peer-process.cc` | N04 exact-birth/principal witness for transport; N02 public process API remains compatible |
| `src/foundation.cc`, `build.mjs`, facade build/package exports | N04 integration owner adds `initialize_ipc` and explicit source list once; all Unix addon sources use hidden visibility |
| `native/platform-foundation/src/ipc-framing.ts` | N04 dormant newline/UTF-8/size/backpressure adapter, reusable by later daemon/client integration |
| `native/platform-foundation/test/ipc*.mjs`, isolated native fixtures | N04 behavior, negative controls and native target tests |

Paths abbreviated `src/` above are under `native/platform-foundation/`. This is one addon,
not separate mutually interposing native libraries. Explicit Node-API entrypoints alone
have default visibility. Both ordinary/test builds and future memory builds must include
the same production translation units; fault controls exist only in the separate test build.
Both addon load orders remain a regression gate.

N05 may concurrently draft/implement, after its own gate, `runtime-types.ts`, `runtime-core.ts`,
`runtime.ts`, `launch.cc` and its tests. It consumes the existing public verified-file facade
and the private checked profile accessor, not canonical path strings. N05 must request a
serialized integration patch from the N04 integration owner for shared build lists,
`foundation.cc` and profile internals; it must not independently edit/extract them. No N05
runtime manifest, staging, selection, launch API or implementation is designed here.
N06 will own construction of expected daemon identity from verified lifecycle records.

The C++ bridge declares an incomplete `ProfileAuthority` retained by `shared_ptr`, with
`retain_profile(napi_env, napi_value)`, `retain_daemon_lease(..., profile)` and checked
operations `revalidate()`, `scope_snapshot()` and `endpoint_binding()` implemented in
`profiles.cc`. Native type tags, live descriptor binding, same native directory identity
and daemon lease purpose are checked there. It exposes no raw directory handle to JS and
no unchecked caller-supplied child path. Endpoint methods below remain native methods,
using this authority. Private C++ handle access is limited to platform implementations.
A closed profile invalidates new operations immediately; retained native references keep
resources allocated until existing IPC cleanup completes. Closing the daemon lease while
listening invalidates and closes that listener; it cannot leave a server accepting without
ownership. Listener lifetime therefore borrows, never independently acquires, that lease.
Profile/lease close marks atomic invalidation and notifies the reactor; listener close also
closes its accepted connections. Retained immutable native authority snapshots and reference
counts prevent concurrent JS close from freeing worker-owned handles. This requires a reviewed
N03 bridge change, not reading its current unsynchronized C++ fields from new threads.
No mutex acquired by JS may be held across an OS call or worker wait. Short critical sections
only pin/check immutable state; long validation runs on control workers and rechecks the
atomic generation afterward. Existing synchronous N03 filesystem APIs are not repurposed
as an async fast path: N04 uses the native retained authority directly off the JS thread.

## Proposed typed API

The package adds only the dormant `@kommutator/platform-foundation/ipc` entrypoint. The
existing `./profiles` exports remain compatible. Internal profile lookup returns a checked
native object only to the internal binding; neither package entrypoint exports the accessor.
Every native entrypoint repeats validation even when called without TypeScript.

```ts
interface ExpectedServer {
  readonly pid: number;        // integer 1..2147483647
  readonly birth: string;      // exact platform-tagged birth, <=256 ASCII bytes
}
interface PeerFacts {
  readonly principal: string;  // canonical numeric UID or SID, <=256 bytes
  readonly pid: number;
  readonly birth: string;
  readonly profileId: string;  // bound to this verified profile, not caller authority
}
interface OperationOptions { readonly timeoutMs: number; readonly signal?: AbortSignal }
interface ListenOptions extends OperationOptions { readonly admissionTimeoutMs: number }
interface PeerWitness {
  readonly facts: Readonly<PeerFacts>;
  recheck(options: OperationOptions): Promise<'alive' | 'dead' | 'unknown'>;
  // Lifetime belongs to the connection; no caller close or raw process handle.
}
type TransportError = 'invalid-argument' | 'profile-closed' | 'profile-unsafe' |
  'lease-unheld' | 'endpoint-in-use' | 'peer-unverified' | 'unsupported-platform' |
  'resource-limit' | 'io-unavailable' | 'closed';
type CloseReason = TransportError | 'eof' | 'cancelled' | 'timeout' |
  'truncated-frame' | 'eof-drain-timeout';
interface NativeConnection {
  readonly state: 'open' | 'eof-draining' | 'closed'; // native atomic state; no OS query
  readonly closed: Promise<CloseReason>; // final logical closure, not cleanup completion
  readonly peer: PeerWitness;
  onReadable(callback: () => void): () => void;     // coalesced; one subscriber
  read(maxBytes: number, options: OperationOptions): Promise<Uint8Array | null>;
  // 1..16384; empty is readiness race, null is EOF
  write(bytes: Uint8Array, options: OperationOptions): Promise<void>; // 1..16384, copied
  close(): Promise<'closed' | 'cleanup-pending'>;
}
interface NativeListener {
  readonly closed: Promise<CloseReason>; // includes unsolicited profile/lease invalidation
  accept(options: OperationOptions): Promise<NativeConnection>; // one waiter per listener
  close(): Promise<'closed' | 'cleanup-pending'>;
}
interface PrivateIpc {
  listen(profile: VerifiedProfile, daemonLease: OpaqueLease,
    options: ListenOptions): Promise<NativeListener>;
  connect(profile: VerifiedProfile, expectedServer: ExpectedServer,
    options: OperationOptions): Promise<NativeConnection>;
}
```

The facade exports `privateIpc: PrivateIpc`. `timeoutMs` is an integer 1..5000, with no
implicit retry. For connect it covers queueing, endpoint work and the prelude together;
for listen it covers creation and arming the listener only. Listen also requires a separate
`admissionTimeoutMs` integer 1..5000 for each future accepted peer, as specified below.
An accept call has its own idle-wait deadline/cancellation and does not reset a peer deadline. Higher layers
pass their **remaining** deadline, never restart the existing 90-ms IPC or 140-ms hook
budget. There is one outstanding read and one outstanding write per connection. Repeated
read/write attempts beyond that fail immediately; there is no implicit JS promise queue.
Read demand and write buffers are admitted under the global pending/buffer budget below.
Close/abort are idempotent and have an out-of-band cancellation flag, so a full work queue
cannot prevent closure. There is no fd/HANDLE, generic endpoint string or token conversion.

`ExpectedServer` is required and is not discovered by probing arbitrary PIDs or endpoints.
N06 supplies it from a verified profile's active owner record, with revision/lease checks
around the connection attempt. N04 fixtures use known child process identities. A well-shaped
expected tuple is not itself lifecycle authority. N04 neither reads an invented active
record nor treats a successful connection as ownership of mutable daemon state.

Errors are fixed categories without payloads, credentials, raw OS strings or full paths.
Native operations validate exact argument count, types, byte lengths, integers, receiver
identity and closed/epoch state. Getter/prototype tricks cannot construct native capabilities.
Outputs are own data properties; exceptions/allocation failures are contained. Queued write
buffers are copies, not mutable/detachable caller ArrayBuffer memory. Completion allocation
failure closes the connection and preserves uncertainty; it cannot claim a write was absent.

## Endpoint authority

Endpoint names are deterministic from the native-bound profile descriptor and scope, never
from a caller path/pipe name. N04 fixes fresh native names: Darwin `agentd-native-v1.sock`
in the verified profile leaf; Windows `\\.\pipe\kommutator-native-v1-<digest>`, where digest is
lowercase SHA-256 of UTF-8 JSON array `["native-ipc-v1",environment,principal,profile_id,directory_identity]`.
Values come from the held native authority and validated descriptor, not JS object properties.
The hash is a collision-resistant name, not an authentication secret. Native Windows accepts
only environment `windows`; Darwin only `macos`. No UNC, WSL or remote hostname is accepted.

Darwin has no general public `bindat`/`connectat`. The implementation obtains the canonical
absolute pathname from the native held chain, revalidates that same chain immediately before
and after bind/connect, and compares the socket leaf identity using no-follow metadata
relative to the held leaf directory. It never accepts `scope.canonicalDirectory` back from JS
as authority. The whole pathname plus NUL must fit `sockaddr_un.sun_path`; otherwise fail
`profile-unsafe` with no temporary-directory alias, global cwd change or shorter fallback.
N03 ownership/ACL rules protect all path parents against the other-principal threat; this
is not a claim of atomic protection against a hostile same-account rename.

Create an AF_UNIX stream socket with close-on-exec, nonblocking mode and `SO_NOSIGPIPE`.
The private parent already denies other users while binding; validate socket UID, type,
mode 0600 and absence of grants before listen. Restrictive mode is applied only to the
newly created socket, never to existing state; this is not N03 ACL repair. Existing path
of any type means `endpoint-in-use`, even if a connect probe fails. N04 never deletes a
stale socket. N06 alone may reconcile it under the reviewed lifecycle contract. Cleanup
unlinks only the inode created by this listener, after held-chain/leaf identity checks;
a mismatch is retained and reported, not removed. A close failure does not authorize a
second listener. Legacy socket name/migration is N06; it is not silently adopted here.

Windows uses byte-mode duplex pipes, `FILE_FLAG_OVERLAPPED`, `PIPE_REJECT_REMOTE_CLIENTS`
and an explicit protected DACL, never a NULL/default descriptor. The first server instance
uses `FILE_FLAG_FIRST_PIPE_INSTANCE`; collision fails closed. The first instance is a
**servable retained instance**, not an unused name-holding dummy: attach it to IOCP and
issue ConnectNamedPipe before listen resolves. A client that connects between creation and
ConnectNamedPipe is processed through the documented ERROR_PIPE_CONNECTED branch exactly
once. Its bytes enter the same verification/prelude path as every later client.

Keep this first server HANDLE throughout listener lifetime, including when it serves a
connection. A connection borrows the instance handle; its logical close cancels/drains all
operations, calls DisconnectNamedPipe, increments the instance generation, and rearms the
same handle when capacity permits. It does not CloseHandle that retained first instance.
The instance cannot be reused before all prior completion records have drained. While it
serves a peer, an additional instance may provide the listener's next pending accept.
Additional instances omit FIRST and use exactly the same security/mode parameters; close
ordinary instances after draining rather than retaining an unbounded pool. On listener
shutdown cancel and drain all instances, including accepted peers, then close the retained
first handle last. Any failure to disconnect/rearm the retained instance fails the listener
closed; never replace it through an ownership gap or silently create another FIRST handle.

`PIPE_UNLIMITED_INSTANCES` is the API constant, with independent native connection and
pending-instance caps; never use a one-instance server. Every connectable instance is
servable or immediately rejected/cleaned under the state machine, including an instance
that connects just before an accept cancellation. There is no never-served anchor.

The DACL grants the current verified user SID `FILE_GENERIC_READ | FILE_GENERIC_WRITE`
(including the create-instance bit needed by subsequent server opens), and SYSTEM
`FILE_ALL_ACCESS`, with no inherited, other-user,
Everyone or anonymous ACEs. Read back owner/control/DACL and reject discrepancies. A client
requests `FILE_READ_DATA | FILE_READ_ATTRIBUTES | FILE_READ_EA | READ_CONTROL | SYNCHRONIZE |
FILE_WRITE_DATA | FILE_WRITE_ATTRIBUTES`; no generic write, append/create-instance,
WRITE_DAC or WRITE_OWNER. This includes the mapped read rights needed by PeekNamedPipe.
Use noninheritable handles and `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`.
The client also reads and verifies the pipe security descriptor and server identity before
sending application bytes.

**Clarification of the parent contract:** client HANDLE access excludes
`FILE_CREATE_PIPE_INSTANCE` (the same bit as `FILE_APPEND_DATA`). The current user SID still
needs server-instance rights for subsequent `CreateNamedPipeW` calls. This DACL does not
prevent arbitrary other code with that same user token from requesting a server handle.
Claiming otherwise would be false. This preserves the existing same-account exclusion;
it does not waive other-user denial or later integration authorization. See ADR I4.

## Peer verification and prelude

Use OS facts from the **owned connected handle**, not a Node private property or a PID
supplied in JSON. Darwin checks `getpeereid` and `getsockopt(SOL_LOCAL, LOCAL_PEERPID)` with
exact returned lengths. Windows uses `GetNamedPipeClientProcessId` on the server and
`GetNamedPipeServerProcessId` on the client, opens the process with
`PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE`, reads TokenUser through
`OpenProcessToken(TOKEN_QUERY)`, and obtains exact creation FILETIME. Keep the process handle
for the whole connection. No pipe impersonation is required: **no thread impersonates**, and
in particular no JS/event-loop callback runs under a client's token. Denied process/token
queries produce unverified/unknown, never an assumed same user or proof of death.

Darwin uses the N02 tagged `darwin-v1:<boot UUID>:<start seconds>:<start microseconds>` from
`proc_pidinfo(PROC_PIDTBSDINFO)` and `kern.bootsessionuuid`, retaining the initial tuple;
there is no pretend stable process HANDLE. Requery the exact PID and compare birth at every
recheck. Process observation is off the JS thread. Different birth means old witness dead;
query failure means unknown. Windows uses `windows-filetime-v1:<uint64 decimal>` without
floating-point conversion. Process witness slots are part of the 256-connection budget,
not the N02 public 256-process-handle quota; both are separately accounted and tested.

A bounded **native transport prelude**, not a new authority mode or JSON-RPC method, closes
the gap between a numeric peer PID and a live participant reporting its exact birth. Both
ends collect their own process birth and peer process observation before application data.
The client first checks OS principal and expected server PID/birth, then sends a client
prelude carrying its own PID/birth, profile UUID and 32 random bytes. The server checks that
claim against OS peer PID/principal/birth, sends its own PID/birth/profile and a fresh
32-byte nonce plus the client's nonce. The client checks these against ExpectedServer and
its initial peer observation, then echoes the server nonce. The server consumes this once,
rechecks its witness and profile/lease generation, and sends a final READY containing both
nonces. The server may resolve accept only after the READY bytes have been submitted fully
to its local transport and final generation/deadline checks pass. The client may resolve
connect only after receiving and validating READY and rechecking its server witness and
profile generation within its original connect deadline. A local confirmation write alone
never resolves connect. Unknown, changed PID/birth, wrong profile, missing echo/READY,
oversized or out-of-order prelude, or timeout closes without exposing a stream.
Client prelude is nonsecret; RPC/grant bytes cannot be sent until connect resolves.

Fix the encoding for implementation: 4-byte big-endian unsigned body length, at most
512 bytes; body is ASCII `JSON.stringify` of one exact array. Client array is
`["kom-native-ipc-v1","client",profileUuid,pid,birth,nonceHex]`; server array is
`["kom-native-ipc-v1","server",profileUuid,pid,birth,clientNonceHex,serverNonceHex]`;
confirmation is `["kom-native-ipc-v1","confirm",serverNonceHex]`; final server READY is
`["kom-native-ipc-v1","ready",clientNonceHex,serverNonceHex]`. UUIDs are lowercase
canonical, nonceHex exactly 64 lowercase hex digits; birth must match the platform's
canonical grammar; no extensions or noncanonical whitespace within a length-delimited
prelude body. Decode with a dedicated bounded native parser (not JS evaluation), compare
canonical reserialization, and retain no authentication secret.

The parser retains an incremental cursor over the four-byte length and exact body bytes;
any prefix/body may span many reads, and one read may contain a complete prelude plus later
bytes. Never require recv/ReadFile boundaries to equal protocol messages. On the server,
bytes beyond the complete confirmation are preserved as untrusted application bytes under
the normal inbound budget, but cannot be exposed before verification and READY submission.
On the client, bytes beyond complete READY are preserved and delivered only after connect
resolves. A trailing second prelude or malformed application bytes are then rejected by
framing, not discarded. Before those transition points, a body of the wrong expected
prelude type fails closed. Bound read-ahead to one 16-KiB chunk and charge it immediately;
never allocate from an advertised length above 512. After switching to application mode,
prelude bytes cannot be reinterpreted or a second prelude initiated.
READY acknowledges transport-prelude validation only. Its local write is not proof of
client receipt, application admission or a message receipt; loss after server acceptance
is the ordinary uncertain disconnect case. Nonces come from the existing OS cryptographic source.
The prelude is native-only, independently versioned, and must be documented in reserved
PROTOCOL/DESIGN §19 before implementation; active Linux JSON-RPC and N01 hello schemas do
not change. It grants no source access and is distinct from N11/N12 HMAC proof.

Do not treat Darwin `LOCAL_PEERTOKEN` as an immutable birth witness: the inspected XNU
implementation looks up the socket's recorded PID when serving that option. Numeric PID
alone is not an exact-birth guarantee. Required controls cover exit/reuse between peer
query, birth query, prelude and completion. The prelude relies on the participating bundled
transport correctly reporting its own birth, under the stated same-account-code boundary;
it is not a cryptographic defense against a malicious same-account process or transferred
socket. Descriptor inheritance/passing is unsupported and negative fixtures must fail any
inconsistent peer/prelude tuple. If target evidence cannot demonstrate the declared peer
checks, that cell remains unsupported; there is no PID-only fallback.

The connection exposes immutable facts and its borrowed recheck witness only after the
prelude. Higher-layer `ipc.hello.pid` must equal observed peer PID. Vendor owner `ppid` is
separately verified and must not be confused with transport PID. Native evidence cannot
select a conversation by cwd or inherited IDs, bypass fork rejection, or admit shared mode.
At every later asynchronous admission boundary the higher layer rechecks the borrowed
witness and its own owner/generation facts; closing the connection invalidates the witness.

## Reactor, readiness and bounded work

One production addon image owns one IPC reactor for the process and admits one Node-API
environment. A second worker environment receives `resource-limit`; worker-thread transport
sharing is not supported in N04. The supported runtime loads that exact addon once. Process
counters are shared across all its listeners/connections, not reset per client or profile.
Tests using a separate fault addon are intentionally separate instances, never an advertised
way to increase production capacity.

The reactor is a dedicated native thread: kqueue on Darwin, IOCP on Windows. Two dedicated
control threads perform bounded profile/process/open work that lacks suitable async APIs.
There are no blocking `napi_async_work` accepts, reads, waits or connects in libuv's shared
worker pool. Even all three dedicated threads stalled cannot consume that pool or run
impersonated JS. No command invokes a shell, changes process cwd, starts a daemon or calls
back into JS from a native worker. Native waits have finite wake intervals or explicit
wake events; work is never silently retried after its owner deadline.

**Readiness is not a pending read.** The API above registers one readiness callback,
coalesced until the next read; `read()` returns a zero-length Uint8Array for a readiness
race (`null` remains EOF). Read, write and witness recheck use the same 1..5000-ms
operation deadline validation. Callbacks receive no bytes; the facade pulls only
when its framing budget permits. Registration occupies fixed connection state, not an
unbounded queued promise or submitted OS operation. Unregister is idempotent.

Darwin uses level-triggered EVFILT_READ/WRITE with filters disabled while backpressured.
A readiness event only sets a coalesced bit. A read command does a nonblocking recv of at
most 16 KiB; EAGAIN returns empty and rearms readiness. A write sends a bounded suffix,
retaining its buffer/operation credit until all bytes finish, deadline or close. One
connection cannot consume more than one read/write quantum per scheduling pass. Ignore
ancillary messages; descriptors received through ancillary data must never be adopted.
Use recvmsg with a bounded control buffer and close any received SCM_RIGHTS descriptors;
truncation/ancillary input terminates the connection. Plain recv would discard information
needed for this explicit unsupported-transfer check.

Windows connects/accepts/reads/writes use overlapped handles attached to the private IOCP.
Use stable per-operation OVERLAPPED storage and one documented completion path; handle
immediate completion, ERROR_IO_PENDING and ConnectNamedPipe's ERROR_PIPE_CONNECTED race
without double settlement. Do not enable skip-on-success notification modes. For idle
pipes, do not leave 256 ReadFile operations pending. The reactor performs a round-robin
PeekNamedPipe readiness scan on overlapped handles (no data copy), no more than 256 probes
per 10-ms scan, and marks ready bits for positive bytes or disconnected pipes. Data reads
are issued only with observed bytes available; each uses min(available, demand,16 KiB).
The reactor is the sole reader, so another local read cannot consume those bytes. Idle
connections consume connection state, not I/O credits. A stalled write consumes one slot,
not all slots. Callback draining and actual IOCP completions have priority over another
scan. Continuous ready peers are served round-robin; no busy-spin loop is permitted.

PeekNamedPipe on overlapped handles is a deliberate public-API compromise, not a claim of
hard latency. If target CPU/latency or completion behavior fails qualification, revisit
this design; do not quietly increase the 64-operation cap, occupy libuv workers or relax
hook timers. An unresponsive local kernel query may delay the dedicated reactor; close
then reports cleanup pending. Existing target/hook qualification must exercise 64 idle
peers followed by another active peer to prove there is no idle-read-slot starvation.

| Resource | Initial hard application ceiling and ownership |
| --- | --- |
| Connections | 256 total slots, including connecting, authenticating, ready-undelivered, closing/unreaped, pending-accept reservations and each retained first instance |
| Listeners | 8 total; one per live profile directory; one retained servable first Windows instance each |
| Pending native work | 64 admitted commands/OS operations, including queued, running, cancelled-unreaped and completion awaiting JS consumption |
| Work partitions | 8 accept slots, 8 control slots (2 executing and up to 6 queued), 48 data/prelude slots; no borrowing that removes a partition's reserve |
| Authenticating connections | At most 8 at once, charged to connection and control/data budgets; no unbounded accepted backlog |
| Per-connection byte retention | 2 MiB incoming and 2 MiB outgoing across native and facade buffers/copies |
| Process byte retention | 32 MiB combined incoming/outgoing across all native/facade buffers, outstanding chunks, copied completion buffers and preludes |
| One read/write chunk | At most 16 KiB; one outstanding of each per connection |
| Frame | Existing 1 MiB UTF-8 byte maximum, plus one newline delimiter |
| Native-to-JS completion records | Fixed 64-record ring; each admitted operation reserves its completion slot up front |
| Readiness/close notification | Fixed bitset and status per connection/listener; not a per-event allocation |
| ThreadSafeFunction | One wake function, queue size 1, nonblocking calls, bounded drain of 16 records per callback |
| Native threads | One reactor plus two control workers; never one thread per connection |

Accept slots account for native posted accepts (at most one per listener), with one fixed
JS waiter record per listener sharing that listener's accept slot rather than allocating
another work item. The first instance is posted even before application accept demand so
a first client is served. Reserve one of the 256 connection slots for the retained first instance at listener creation
and keep that reservation for its entire lifetime, whether disconnected, posted, connected
or recycling. Every additional instance also reserves a connection slot before creation;
completion transfers its reservation to the peer. Thus at most 256 pipe instance handles
exist across all listeners, including retained instances, not 256 plus hidden anchors.
Suspend additional posting at capacity without allocating another handle or deferred queue.
If the first instance becomes idle while another accept is posted for that listener, cancel
and reap that posted accept before rearming the retained first instance; its reserved slot
remains owned throughout. Any client already connected to either instance follows normal
admission or rejection/cleanup, including ERROR_PIPE_CONNECTED. At a full authentication
budget, the reactor services a connected first instance by rejecting/disconnecting it,
not by leaving it ignored. An idle retained instance can reduce available active-peer
capacity; 256 is a total resource ceiling, not a guarantee of 256 simultaneously active
peers plus extra listeners. Tests assert this accounting explicitly.

Each listener has at most one verified ready-undelivered peer. Stop creating/posting additional instances
while that ready slot is occupied; a recycled retained instance remains serviced for prompt
capacity rejection rather than accumulating another ready peer; other already admitted peers still complete within their
own deadlines. A ready peer is charged to connection/buffer/admission budgets until delivered
or expired. Closing/aborting an accept waiter removes only that waiter, not listener ownership;
it cannot cancel an already delivered connection. Listener close cancels all its peers.
The first instance remains servable and recycled after cleanup, so retaining name ownership
never depends on leaving a dummy pipe client permanently stuck. Kernel backlog
and pipe buffers are OS resources, not part of the 32-MiB userspace byte ceiling. Request
16-KiB input/output pipe buffers and 16-KiB socket send/receive buffers, record effective
values in fixtures, and bound the number of handles; the OS may round or allocate more.
The byte cap is not a promise that V8's heap/RSS is 32 MiB: JSON objects, Unicode strings
and runtime overhead are separately bounded by framing/queue limits and measured in tests.

Native work reservation is released only when both kernel ownership and delivery/discard
of its completion end. JS buffer copies reserve destination bytes before copying and
release source credits only afterward. Global pressure causes immediate pre-dispatch
`resource-limit` for new work and disables read readiness for full consumers. Readiness
notification coalescing cannot lose a transition: retain the dirty bit until consumed;
a nonblocking TSFN `queue_full` leaves a wake pending for the already queued callback to
drain/rearm. A close status has reserved per-connection storage, so event pressure cannot
suppress closure. No worker blocks waiting for JS to make room.

### Per-peer admission deadlines and silent clients

At the earliest native observation of an accepted/connected peer, record monotonic
`acceptedAt` and immutable `admissionDeadline = acceptedAt + admissionTimeoutMs`, **before**
queueing profile/process verification. On Darwin this is the accept return; on Windows it
is the native ConnectNamedPipe completion observation (or the ERROR_PIPE_CONNECTED branch).
The listen-creation deadline has no role in later admissions. The admission deadline covers
control-worker queueing, OS peer queries, all prelude fragments, READY submission and delivery
to a waiting accept caller. The client additionally retains its independent original connect
deadline. No byte, phase transition or repeated accept call restarts either deadline.

An idle accept waiter has the timeout supplied to that call, starts at call entry, and may
expire without closing the listener. An idle posted OS accept reserves an accept/connection
slot but has no peer admission timer until a connection is observed. A peer can be serviced
without a current JS waiter, but ready-undelivered state remains subject to the original
admission deadline; expiration closes it. Each native scheduling pass checks deadlines before
submission, and every control/completion return checks again before publication. Deadline
scanning is reactor-owned, not a JS timer that can be blocked by application code.

At most eight peers may be authenticating or ready-undelivered process-wide. Excess arrivals
are rejected and disconnected/closed, not queued without a deadline; they still retain any
already reserved credits until cleanup. On expiry mark the epoch closed, cancel pending
work, and release the admission/connection/work/byte credits only as their real ownership
ends. The accept slot can be reposted only when the prior accept operation is reaped and a
new connection reservation is available. Eight silent peers therefore expire and permit a
subsequent legitimate peer after their bounded cleanup in the ordinary responsive-kernel
case. An unreturning kernel operation keeps its credits and yields cleanup-pending; it is
not declared reclaimed merely because its timer fired. OS scheduling can delay the initial
native observation or cancellation, so these are monotonic logical deadlines, not a hard
wall-clock guarantee of when the kernel releases resources.

## Cancellation, teardown and uncertainty

Each native resource has a generation and each admitted operation an immutable resource
ID/generation/op ID captured before dispatch. JS promises/callbacks belong to that generation,
never a reusable OS handle value. There are two distinct terminal paths: **hard close** for
abort/explicit close/timeout/authority invalidation, and **orderly EOF drain** for an otherwise
valid stream ending. They must not share an unconditional terminal-before-data routine.

Hard close sets state `closed`, cancels interest/submission, suppresses late success/data,
and settles original outstanding operations once with the terminal reason. Profile/lease
invalidation, revoked higher-layer authority, wrong generation and explicit cancellation
always take this path, including during an EOF drain. No buffered response is delivered
under an invalidated authority to make a pending call look successful. Late completions
still dispose storage and return credits, but cannot revive a resource or settle a newer
operation. JS callback exceptions are contained and hard-close the affected connection.

The readonly `closed` promise is allocated before publishing each connection/listener and
fulfilled exactly once with a fixed reason at final logical closure. Native per-resource
terminal state and reserved notification bits survive a full completion ring. Hard-close
notifications take precedence over data; **orderly EOF notifications are ordered after the
bounded preceding-data drain below**. Neither notification depends on a pending read/write
or subscribed readiness callback. Preallocate fixed reason values. Environment destruction
is the sole exception to JS delivery: when the environment is no longer callable, native
cleanup discards references without calling it. Repeated notifications cannot replace an
already settled terminal reason.

### Orderly EOF and preceding responses

On the first native indication of orderly read-end, atomically enter `eof-draining`, freeze
new writes and request admission, and record a receive-sequence barrier plus monotonic
`eofAt`. Do **not** invalidate the receive generation or discard successful read completions
already preceding that barrier. The readonly state getter reads this native atomic state;
framing/dispatch checks it immediately before request admission, including for frames already
queued in JS. The final admission gate is a native atomic generation/state check-and-claim,
not a JS getter followed by an asynchronous gap. A claim ordered before the EOF transition
counts as already admitted; a claim ordered after it fails. No request, notification, hello
or new grant proof can acquire admission once EOF is known. A server receiving a request followed by client half-close does not gain permission
to admit that request during draining; request-after-half-close service is not supported.
Previously dispatched requests are not rolled back, but no new outbound frame is started.

Darwin `EV_EOF` is a read-end indication, **not proof that the socket's receive buffer is
empty**. Keep the descriptor and bounded read machinery until recvmsg returns zero, draining
preceding buffered bytes under the same budgets; preserve ancillary-data rejection. A
Windows orderly broken-pipe/read-end indication similarly follows earlier successful read
completions in the per-connection receive sequence. A successful native read queued before
EOF remains a successful byte result, never rewritten to `closed` just because JS drainage
was delayed. Data and EOF may share a readiness/completion batch; process them by receive
sequence and explicit EOF state, not by a terminal-bit priority shortcut. Genuine I/O errors
are hard-close cases rather than invented orderly EOF.

The framing adapter owns a private EOF barrier acknowledgement, installed when it adopts
the connection. It receives an out-of-band EOF-pending signal and runs a bounded drain even
when ordinary request consumption is paused. It first discards queued **unadmitted requests**
and cancels their queue reservations, making budget available without dispatching them. It
preserves preceding bytes and complete response frames for requests registered as in flight
on this exact connection/generation **before EOF**. Only schema-valid responses matching an
existing pending request ID can settle those requests; this pending-response map is capped at 64 entries
process-wide for the dormant native framing adapter, with reservation before submission; unknown IDs, inbound requests,
notifications, duplicates and prelude/auth frames cannot become new authority or work.
Any current local authority invalidation overrides draining immediately. A peer exiting
normally after sending a reply does not, by itself, invalidate a reply received on the
already verified stream; no new process or authority is adopted from that reply.

Drain from already queued reads and, when indicated, remaining kernel bytes in 16-KiB
chunks. Process at most 16 completed frames per JS drain pass and retain the existing
16-per-connection/64-global frame and byte ceilings. Settlement of an eligible response
removes its pending entry once; it is not re-enqueued into the paused request consumer.
The adapter acknowledges the EOF barrier only after all preceding successful reads have
been processed, recv/read-end is complete, and complete eligible response frames have
settled their existing pending calls. `closed` then fulfills with `eof`; only afterward
are unresolved waiting calls rejected and remaining facade storage disposed. Native read
promise settlement alone is not the adapter's acknowledgement: awaiting/parsing those
bytes must finish before it acknowledges. This prevents a closed-promise handler from
clearing a complete final response whose read promise just resolved.

The EOF drain has one immutable deadline `eofAt + 100 ms`, never renewed by bytes or JS
progress. Each pending RPC retains its original deadline too; draining cannot extend a
90-ms call budget. The reactor enforces the drain deadline even if the consumer never
resumes. If the deadline, memory budget or consumer progress prevents completion, transition
to hard close with `eof-drain-timeout` (or `resource-limit`), discard the remaining buffered
bytes and report unresolved calls as transport-unknown. Do not fabricate successful EOF or
non-admission. OS scheduling and JS stalls can delay delivery of that failure, but they
cannot restart the logical deadline. Already settled valid responses are not rolled back.
For a raw-byte consumer with no framing adapter, preserve ordered successful read results
and expose final read-null after preceding data; it must consume to that boundary within
the same drain budget, after which closed settles. EOF-pending does not wait forever for
an idle/backpressured raw consumer.

At actual read-end, invalid trailing UTF-8 or a nonempty frame fragment without its newline
is `truncated-frame`, not a complete response. Settle any preceding complete eligible
responses first, then fail unresolved calls and finalize that reason. No fragment is
silently appended to a later connection or treated as a complete JSON value. The client
response-id map and its cancellation flags bound exactly which response settlements are
permitted; drain is not a generic "deliver all queued frames" exception.

The framing adapter subscribes to terminal/EOF state before installing readiness or accepting
frames. Its hard-close/final-EOF cleanup runs even while backpressured: unregister listeners,
reject queued writers and unresolved consumers once, clear remaining partial/frame queues,
and release all **facade-owned** byte/frame credits once. It does not remove retained
outbox/replay records or undo dispatched handler work. Native OS-owned credits remain until
reaped; EOF-draining owns its native/facade buffers and event-loop keep-alive until acknowledged
or expired. Locally known close/invalidation is never held behind data drainage. Remote EOF
not yet observed behind disabled reads is not promised to be detected instantaneously.

Windows CancelIoEx is a request, not completion. Preserve OVERLAPPED, buffers, process
witness and connection storage until the corresponding completion is observed; ERROR_NOT_FOUND
is not proof that storage can be freed. Drain terminal IOCP packets before releasing the
handle/epoch. No FlushFileBuffers or synchronous disconnect wait is added to close. Darwin
removes filters, shuts down/closes the socket on the reactor and drains referenced events;
reference-counted operation state prevents fd-reuse/use-after-free. Failed cleanup is
reported and remains charged; a repeated close may observe completion, not retry unsafe
unlink or reopen. Never cancel by deleting a lease file.

`close()` has a 100-ms observation budget independent of caller operation deadlines. It
returns `cleanup-pending` if native ownership remains; this is not permission to unload the
addon or reuse the capacity. The reactor continues reaping without delivering application success/data
callbacks; terminal closure remains observable through the separate `closed` promise. This budget does not extend the caller's hook budget: hooks request close without
waiting beyond their own remaining time. Environment cleanup uses a Node-API asynchronous
cleanup hook; it closes admission, aborts the TSFN and frees queued payloads even when the
callback receives a null environment. It removes the cleanup hook only after workers and
all OS-owned operation storage are reaped. It must never join a blocked worker on the JS
thread. If a kernel call never returns, process teardown can remain pending; native source
must not unload or free reachable storage to manufacture a clean exit. Qualification and
outer test-process deadlines expose this limitation.

A write promise resolves only after all bytes are accepted by the local OS transport. It
means neither application admission, durable commit, receipt nor peer consumption. A
positive pre-submission queue refusal can establish that this transport submitted no bytes.
Once any bytes were submitted, abort, timeout, partial write, completion allocation failure
or lost response leaves application outcome **unknown**. N04 closes the stream on an
incomplete write so a later request cannot append to a truncated frame. It never resends.
The higher layer retains its operation UUID and performs explicit reconciliation under
DESIGN §19; transport closure cannot advance a receipt or retire an owner.

### Event-loop reference policy

ThreadSafeFunction thread-acquisition counts and event-loop references are different. Use
`napi_ref_threadsafe_function` / `napi_unref_threadsafe_function` only on the owning JS
thread, with one centralized keep-alive count. Import alone creates no running reactor;
if a TSFN is allocated eagerly it is immediately unreferenced. Starting the first operation
references it **before** handing work to native threads. Node promises by themselves are
not relied on to keep the event loop alive.

Keep-alive owners are: each live listener; each live/connecting/accepted-undelivered
connection (including EOF-draining); each unsettled public operation promise; and each native operation or terminal
notification not yet reaped/delivered. These categories have distinct tracked ownership
flags, so a transition can transfer/release them without underflow or a temporary zero.
A listener and an otherwise idle established connection intentionally keep the process
alive until closed. There is no public `unref` API in N04. On worker-side close/completion,
the existing owner remains charged until the JS-thread drain processes the terminal state
and any promise settlements; workers never change Node-API ref state directly.

A failed connect releases its connect owner only after its rejection is settled and all
native work is reaped. Closing a connection/listener drops the live owner at logical closure,
but terminal-delivery, pending promise and native-cleanup owners remain until their own
completion. After final close, the last JS drain settles the final promises/terminal notice,
confirms no queued work or native ownership remains, and unreferences the TSFN immediately
when the count reaches zero. Do not wait for the environment cleanup hook to unref: that
would prevent ordinary loop exit from ever reaching the hook. Unreferencing does not destroy
the TSFN or free worker-accessible storage. Idle native threads wait on their wake mechanism;
they are stopped/joined asynchronously by the environment cleanup hook when Node exits.
A later operation in the same live environment may ref the idle TSFN before submission again.

An outstanding blocked kernel operation deliberately keeps its cleanup owner/reference;
`cleanup-pending` does not promise normal process exit. Explicit environment teardown aborts
admission and follows the asynchronous cleanup protocol above without waiting for JS promise
handlers. Fresh-process tests distinguish this declared kernel-stall limitation from an
avoidable ref leak. No private libuv/Node handle is accessed to implement reference counting.
See [Node-API event-loop reference semantics](https://nodejs.org/api/n-api.html#deciding-whether-to-keep-the-process-running).

## Framing and later integration

`ipc-framing.ts` is dormant and has no imports from CLI/agentd runtime entrypoints. It
performs incremental UTF-8 validation and newline framing, bounds bytes before decoding,
accepts the existing JSON-RPC envelope and closes only the offending native connection
on malformed/oversized input. Outgoing serialization checks actual UTF-8 bytes, then sends
bounded chunks respecting native backpressure. One framing adapter exclusively owns the
connection's writer for the whole encoded frame **including its terminating newline**.
Once adopted by the framing adapter, the native connection enters framed-writer mode:
ordinary raw write calls and a second framing adapter are rejected. A private native tagged
frame-owner capability, not a JS label or numeric handle, authorizes its chunk writes.
This prevents another writer from slipping a frame between two awaited chunks.

The internal begin-frame operation validates the complete UTF-8 byte length (at most 1 MiB
plus newline), reserves its retained buffer credits, and establishes one native monotonic
absolute deadline from the caller's remaining budget. At most one frame owner exists per
connection; queued frames use the existing bounded framing queue, never an unbounded write
promise chain. Every chunk and final newline uses that same owner and deadline; successful
chunks cannot renew it. Finish requires the exact advertised byte count, final newline,
all chunk completions, and live generation/deadline checks before releasing ownership to
the next frame. Discarding the capability while a frame is active cancels that frame.

Set the frame-submission flag before invoking the first native chunk write. Before that
point, validation/queue refusal can reject the frame without tainting the stream. From that
point until successful finish, **any failure closes/taints the whole connection before another
frame can start**: later-chunk pre-dispatch resource refusal, cancellation between successful
chunks, timeout with no write currently pending, serialization/copy/completion failure,
hard closure or native partial write. Orderly EOF freezes new chunks/frames and leaves
an incomplete outgoing frame unknown; it uses the bounded response-drain path rather than
promoting EOF alone to authority invalidation and dropping a valid response already received.
A response can independently establish its registered operation result even while that
outgoing frame's transport completion is unknown. This rule is deliberately conservative even if a
particular failed chunk submitted no bytes: earlier chunks may already be present. Never
append a new frame or automatically resume/retry the remainder. The frame result is unknown
after submission unless a higher-layer application result independently establishes it;
the native single-write outcome cannot prove non-admission of the whole frame.

Split multibyte codepoints, newline at the limit, many tiny frames and never-terminated
frames are mandatory controls. Whole-frame controls also force first-chunk success followed
by second-chunk queue refusal, cancellation/deadline between chunks, a concurrent competing
writer, and a delayed final newline. Assert closure occurs before any later frame's bytes
are submitted and that no chunk refreshes the frame deadline.

Bound parsed-but-undispatched frames to 16 per connection and 64 process-wide, charged
also against retained serialized byte budgets. Stop pulling when full; do not build an
unbounded promise chain like a naive socket data listener. Preserve serial admission per
connection and the independent existing maximum 16 operation-status lookups. There is no
new method dispatch before `ipc.hello`. Framing alone supplies no `IpcPeer` authority.
N04 test consumers can echo synthetic frames; production dispatch is wired in later tasks.
Linux `packages/agentd/src/ipc.ts` and `packages/cli/src/ipc-client.ts` remain unchanged.

N06/later integration must create native transport only with a verified profile, retained
daemon lease and expected owner identity. Before that integration, update the reserved
DESIGN §19 and PROTOCOL sections for this prelude, byte/queue/cancellation contract and
client HANDLE-rights clarification; reconcile the executable experimental schema if an
actual JSON wire change is subsequently proposed. No active schema/runtime-contract bump
is implied by this dormant design. Shared-source auth remains N11/N12; neither prelude
profile equality nor an OS peer witness admits shared RPC methods.


### Implementation framing and cleanup constraints (2026-12-05)

The private outbound framing helpers share one positive safe-integer request-ID
high-water mark per connection across `send` and `request`. IDs increase strictly
and are burned on admission even if later serialization, submission or response
fails; no reset, retry or automatic reconnect is implied. Generic inbound JSON-RPC
IDs and responses to inbound string IDs retain their existing wire semantics.
This private helper restriction changes no executable production schema.

Incremental framing bounds JSON container depth to 64 and total value/key nodes to
65,536 before admitting decoded data. Its 32-MiB process and 2-MiB directional
accounts are logical native/serialized-byte retention ledgers, not exact V8 heap,
UTF-16 string, object, allocator or RSS bounds. Those representations and runtime
costs still require measurement/security review; no total-process-RAM promise is made.
Reads request at most `min(16384, 1048577 - partialBytes)`. On a complete line, the
adapter reserves and compacts any read-ahead carry before dropping consumed backing
storage and converting the completed frame. Earlier queued requests retain their
credits. Insufficient headroom pauses pulling/conversion, retaining at most one
charged complete undecoded frame, until consumption or EOF disposal frees capacity.
No promise queue or deadline renewal is introduced. EOF still discards unadmitted
requests and preserves only matching already-registered responses.

Environment cleanup uses one owned public `uv_async_t` solely to signal cleanup
completion back to the Node loop; it does not carry transport bytes, use libuv's
worker pool or expose a private Node handle. The existing reactor joins control
workers and reaps native I/O before signaling. The loop callback removes the async
cleanup hook and closes that owned signal without invoking JavaScript. Runtime
ownership extends through late native wrapper/credit finalization. The build uses
public libuv headers/symbols from the exact pinned Node 26.13.0 distribution; this is
not a claim of arbitrary-version Node-API-only ABI portability.

## Traceability, validation and open gates

| Parent requirements | N04 contribution or explicit allocation |
| --- | --- |
| R1/G1 | Native bounded transport substrate; actual messaging/vendor qualification remains later work |
| R2–R3/G2 | Verified calling process evidence, no cwd/session inference; conversation/project authority remains binding integration |
| R4–R5/G3 | Fixed actionable transport failures; packaging/setup/policy flows belong to N05 and consumer installation |
| R6/G4 | Borrowed daemon lease, exclusive endpoint and concurrent connections; launch/singleton recovery remains N06 |
| R7/G5 | Profile-derived environment-separated endpoint; unchanged WSL/Linux adapter |
| R8/G6 | Protected endpoint, principal/birth checks, bounded malformed input and second-account target gate |
| R9–R10/G6 | Versioned prelude, epoch fencing and unknown post-dispatch outcomes; update/recovery journals remain their parent tasks |
| R11 | Separate source/control/native/vendor evidence; no qualification claim from this document |
| R12–R16/G7 | Provides private transport only; opt-in, grants, labels, common-state/revocation semantics remain N11/N12 and their integration tests |

Required review/control corpus: exact argument bounds and forged/foreign/closed capabilities;
profile substitution before/after endpoint work; lease close while listening; duplicate
listener and occupied/non-socket path without unlink; two concurrent peers; mismatched
profile/PID/birth/principal; native prelude invalid type/length/nonce/order/timeout; unknown
process observations; PID exit/replacement at every verification boundary; 256th/257th
connection, 64th/65th operation and byte/TSFN pressure; idle-peer fairness; partial writes,
zero-byte/EAGAIN reads and disconnects; close while queued/running/completed; late completion
after generation reuse; callback/allocation failure; environment teardown under full load;
ordinary/test addon both load orders. Add fragmented length/body and coalesced confirm/application and READY/application controls,
lost/delayed/invalid READY, witness failure after confirmation, accept-wait cancellation,
verification queue delay, partial-prelude trickle without timer renewal, and eight silent
peers followed by a valid peer with observed capacity recovery. Close an idle/backpressured
consumer via profile/lease invalidation with no pending read, and separately exercise idle
peer EOF with no buffered data; assert one terminal
notification, prompt facade queue-credit release, no stale data callback and native credits
released only after reaping. Fresh child-process controls must prove import-only exit,
failed-connect exit, final listener/connection-close exit, idle live resources keeping the
process alive, and pending operations keeping it alive through promise/terminal settlement.
Use a parent deadline and positive progress markers; forced child termination cannot count
as a passing normal-exit control. Add delayed-JS-drain cases where a successful read and
EOF are both queued before delivery: a complete final reply must settle before closed;
fragmented/coalesced replies and Darwin EV_EOF with buffered data must preserve receive
order. Test a valid response followed by a truncated frame (only the valid response settles),
queued/new requests after EOF (zero new dispatches), invalidation during drain (no response
under revoked authority), and a permanently paused consumer (deadline failure and credit
recovery, never an infinite EOF wait). Tests need positive witnesses showing the attacked
path was actually reached, not merely a timeout or a missing callback.

Windows target fixtures additionally cover a first client before ConnectNamedPipe posting,
a first client after posting, sequential first-handle disconnect/reuse, concurrent later
instances, cancellation with ERROR_PIPE_CONNECTED, last-client close/reconnect without a
name-ownership gap, listener teardown, first-instance collision, multiple instances,
remote denial, exact client access mask, same-SID limitation, second standard-user denial,
pipe server/client PID lookup, token-query denial, sync/pending/error/connected completion
paths, cancellation race and orphaned pipe-instance cleanup. Darwin target fixtures cover
owned socket metadata, path length, parent substitution, native peer PID/UID, exact birth,
SCM_RIGHTS rejection, kqueue close/reuse and socket inode cleanup. Native memory diagnostics
must execute these fixtures explicitly before claiming N04 ASan coverage; linking `ipc.cc`
into an N02-only suite is insufficient.

Open N04 gates are exact target SDK/API compilation,
source/security review of the implementation, native N17/N18 execution and second-account
checks. Existing vendor, day-long, physical-subnet and reboot gates remain open. The primary
sources below establish API shape, not an observed passing runtime. No build, test, service,
installation, runtime provisioning or target execution was performed for this design.

## API evidence checked for this draft

- [Apple socket options and pathname size](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/un.h)
  define LOCAL_PEERPID and the fixed Unix socket pathname field; verify the selected SDK too.
- [Apple socket implementation](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c)
  shows why LOCAL_PEERTOKEN cannot be assumed to pin an original birth across PID reuse.
- [Apple process fields](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/proc_info.h)
  supply the exact start fields used by N02; [kqueue manual](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/kqueue.2.html)
  describes readiness coalescing and descriptor close behavior.
- [Microsoft pipe security](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights)
  explains create-instance access and the generic-write alias; [CreateNamedPipeW](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-createnamedpipew)
  defines first instance, overlapped and instance-count semantics.
- [GetNamedPipeServerProcessId](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeserverprocessid)
  is the selected public server-PID API; its actual client-handle behavior is a required target control.
- [PeekNamedPipe](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-peeknamedpipe)
  motivates overlapped handles for the bounded readiness scanner.
- [CancelIoEx](https://learn.microsoft.com/en-us/windows/win32/api/ioapiset/nf-ioapiset-cancelioex)
  requires retaining operation memory until completion; [Node-API](https://nodejs.org/api/n-api.html#asynchronous-thread-safe-function-calls)
  defines bounded nonblocking TSFN delivery and teardown callbacks. Qualification uses pinned Node 26.13.0 headers/runtime, not the moving documentation version.

- [OpenProcessToken](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-openprocesstoken) and [GetProcessTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes) define the selected process-query rights and exact timestamp representation.
- [Node net.Socket construction](https://nodejs.org/api/net.html#new-netsocketoptions) documents the public fd alternative weighed in ADR 001; no private Node descriptor access is proposed.
