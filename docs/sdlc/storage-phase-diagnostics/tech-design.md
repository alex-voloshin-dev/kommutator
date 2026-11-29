---
type: tech-design
feature: storage-phase-diagnostics
status: draft
date: 2026-11-29
review_decision: proceed
decisions:
  - Qualify low-load synchronous dispatch and transaction observations without moving storage or changing outcomes.
  - Use static bounded memory records and an optional asynchronous export lane; disable capture by default.
  - Treat phase evidence as lossy retrospective observations correlated with independent probes.
components:
  - Optional hub phase recorder in runtime and context
  - Transaction and dispatch boundary instrumentation
  - Standalone bounded private export lifecycle
  - External availability correlation and isolated acceptance harness
risks:
  - A blocked hub thread cannot flush or publish fresh evidence until it resumes.
  - Diagnostic writes and clocks add observer overhead and may share the stressed disk; outstanding filesystem requests may extend natural process lifetime.
  - Missing records and crash loss prevent complete attribution or outcome inference.
  - Existing transaction error precedence must be verified independently before instrumentation is merged.
---

# Bounded hub dispatch and transaction phase evidence

## Scope, assumptions and evidence

This is a proposed low-load diagnostic design, not implemented behavior, an availability fix,
or an authorization to enable collection. Its input is the reviewed
[storage isolation research](../hub-storage-isolation/research-brief.md), the current
[architecture map](../../ARCHITECTURE.md), [roadmap](../../ROADMAP.md), and
[protocol boundaries](../../knowledge/protocol-and-boundaries.md). No PRD exists.
Assumption: the investigation needs to distinguish time spent entering a transaction,
executing its body, committing, dispatching and submitting a response before deciding
whether a storage-owner experiment is justified. The proposed numeric budgets below
are acceptance limits to test, not measured performance claims.

Source inspected at design baseline `09f086b`: `packages/hub/src/context.ts`,
`rpc.ts`, `server.ts`, `index.ts`, `routing.ts` and `board.ts`. One synchronous SQLite
connection and the transport callbacks share a thread. `transaction()` encloses the
domain body in BEGIN IMMEDIATE/COMMIT; dispatch serializes its result; server sends
the resulting frame. Not all database accesses use `transaction()`: reads, HTTP API
work and startup are outside its coverage. A long handler interval alone cannot
distinguish SQL from validation, event subscribers, serialization or scheduling.
The research does not establish a universal historical cause or a Windows I/O issuer.

| Derived goal | Design component and acceptance |
| --- | --- |
| Locate long synchronous work | Static dispatch/transaction phases; injected-stall tests |
| Preserve all domain outcomes | Optional recorder, no awaits in domain paths; equivalence tests |
| Avoid collecting application data | Closed schema and fixed enums; adversarial privacy tests |
| Bound observer resource use | Fixed ring, one export operation, byte/time caps; saturation tests |
| Interpret evidence honestly | Monotonic durations, external process identity and probe windows; correlation tests |

Excluded: moving SQLite into a worker, per-statement tracing, new readiness endpoints,
automatic retries, recovery decisions, pragma/checkpoint tuning, migrations, daemon or
hook instrumentation, and closing issue #22 or day-long/subnet/reboot acceptance.

## Boundaries and integration

Add a small hub-local recorder module with no protocol dependencies beyond a compile-time
method allowlist. `createHubRuntime` accepts an optional recorder object owned by the
hub implementation; `HubContext` carries its optional internal handle. Existing callers
that omit it retain their behavior. It is not an arbitrary per-phase callback API.
Recorder entry points accept only primitives already selected by trusted instrumentation,
never a raw request, result, exception, SQL statement or domain object. Public construction
accepts bounded configuration, not untrusted code on the transaction path.

The recorder owns a synchronous stack of dispatch scopes, maximum depth eight, and numeric
dispatch/transaction ordinals local to this capture. Push/pop in `finally`; exceeding depth
suppresses that scope and descendants, counts loss, and restores the parent on exit. A
transaction outside a dispatch uses dispatch ordinal zero. A reentrant subscriber therefore
cannot overwrite the outer correlation. The recorder never changes `ctx.now` or `ctx.newId`,
which supply application timestamps/identifiers. No AsyncLocalStorage or await is necessary.

`server.ts` owns optional transport observation using the same recorder as its runtime;
when an injected runtime has no recorder, server observation is disabled too. Before invoking
dispatch, server obtains a no-throw optional diagnostic token and retains it in a local
variable outside the existing try/catch. A narrow internal dispatch wrapper accepts that
token and creates/restores its scope; the token remains available to server even when
dispatch throws. Direct runtime calls create their own token and keep the existing
`dispatch(): string | undefined` contract. Suppressed/disabled capture uses no token and
must not reuse the parent ordinal. Observe both primary and existing fallback reply sends
with the retained token; no ordinal is attached to an exception or wire reply. Do not put
ordinals into RPC responses, peer identity, requests or event payloads.
Standalone `index.ts` owns recorder creation/disposal. Tests may create it without disk export.

## Phase model and failure semantics

Each phase has `enter` and `exit` records; exit outcome is only `ok` or `throw`.
Final records identify scope completion, not mutation success. Fixed phases are:

| Scope | Phases and meaning |
| --- | --- |
| Dispatch | `dispatch`, `decode`, `invoke`, `encode`; decode covers size/JSON/envelope validation; invoke includes parameter validation, handler and post-commit events; encode is response construction, including error replies |
| Transaction | `tx`, `begin`, `body`, `commit`, `rollback`; body starts only after BEGIN returns; commit success means the COMMIT call returned |
| Transport | `reply-submit`; brackets existing `ws.send`, recording local return/throw only |

Dispatch has a fixed terminal category: `reply`, `notification`, `invalid`, or `throw`.
Known method names use the hardcoded supported method enum; all other input maps to `unknown`.
Malformed/oversized requests never copy their method. RPC fault codes, error messages and
request IDs are unnecessary and omitted. A normally completed notification has no encode
or reply-submit. If the existing RPC `onError` throws while handling a notification failure,
dispatch throws and the server's existing catch can encode and submit its fallback response.
Observe that fallback with the original token, including its local throw outcome, without
moving or containing existing application error callbacks. If `onConnectionError` itself
throws before the fallback attempt, preserve that behavior and do not invent a send record.

Errors converted into an RPC response have a `reply` terminal category. The preceding
failure can be invoke-throw or invoke-ok followed by encode-throw: result serialization can
fail after successful invocation (and after commit). Preserve the current dispatch catch
scope, including its existing `onError` call and notification check, then observe the separate
error-response encoding attempt. Multiple sequential encode intervals may share the same
dispatch ordinal, ordered by event sequence; no new exception category or retry is implied.
Server fallback encoding likewise occurs outside the completed dispatch scope with its
retained ordinal. Response size rejection remains the existing wire error, with no response
content copied into diagnostics. A primary reply-submit throw can be followed by the existing
fallback encoding/send; observe both attempts without adding, suppressing or awaiting either.

Normal transaction order is tx-enter, begin-enter/exit, body-enter/exit, commit-enter/exit,
tx-finally. On BEGIN failure, emit begin-exit(throw) and tx-finally; do not attempt a new
rollback. On body or COMMIT failure, record its throw, then the existing rollback attempt
and its return/throw, then tx-finally. Instrumentation must preserve whichever exception
the implementation would otherwise propagate, including object identity for direct callers.
At the inspected baseline a rollback failure can replace the body/COMMIT error. A separate
error-preservation repair, if adopted first, becomes the equivalence baseline; instrumentation
must not silently implement that repair or revert it. Record both phase failures without
reading either exception. An `exit` record may be dropped independently of `enter`.

Use try/catch/finally around the existing synchronous operations without changing their
order or catch scope. A no-throw guard contains every diagnostic operation, including clock
access, scope allocation, serialization and finalization. A failed recorder disables itself
and increments a saturating internal fault counter if possible. It must not call the normal
RPC `onError` reporter, which is an independent existing behavior. No diagnostic exception
may become a handler error, replace an original exception, trigger rollback, suppress commit,
skip a notification, or change a reply. Sink code runs only in the deferred drain, never inside
BEGIN/body/COMMIT or the frame callback. Catch synchronous sink throws and rejected promises;
disable export and discard pending records, without retrying RPCs or throwing asynchronously.
Arbitrary deliberately blocking third-party callbacks cannot be made safe by try/catch;
production uses only the owned exporter, with controlled throw/reject injection in tests.

Reply submission is neither peer receipt nor read acknowledgement. Do not add an awaited
send callback, change host-replacement fencing, or count close/write as delivered. A COMMIT
return does not establish receipt of a reply; absent COMMIT exit does not prove non-commit.

## Record schema, resource bounds and output

Use a fixed-width numeric ring internally (no retained domain references), with 1,024 slots
and at most 128 bytes per slot. The closed exported JSONL schema is version 1. Every record
has exactly the common fields `v` (1), `kind` (the discriminant below), `capture` (32 hex
characters), and `seq` (nonnegative safe integer), plus only its variant's listed fields:

| `kind` | Additional allowed fields |
| --- | --- |
| `header` | `build` (release version, <=32 characters, or `unknown`), `pid` (positive integer), `wall_ms`, `mono_before_us`, `mono_after_us` |
| `phase` | `dispatch`, `tx`, `mono_us`, `phase`, `edge` (`enter`, `exit`, `finally`); `method` (supported enum or `unknown`); optional `outcome` (`ok`, `throw`) only on exit; optional `terminal` (`reply`, `notification`, `invalid`, `throw`) only on dispatch-finally |
| `anchor` | `wall_ms`, `mono_before_us`, `mono_after_us` |
| `counters` | `full`, `depth`, `budget`, `export`, `oversize`, `faults` |
| `summary` | `mono_us`, `reason` (`duration`, `bytes`, `shutdown`, `recorder-fault`, `counter-limit`), `full`, `depth`, `budget`, `export`, `oversize`, `faults` |

No optional fields beyond those listed are permitted. Time values are nonnegative safe
integers in milliseconds or microseconds as named, monotonic values relative to capture
creation; ordinals and counters are nonnegative safe integers. `phase` values are the fixed
enum in the phase table, with `finally` only for `tx` and `dispatch`. A summary is a best-effort
terminal observation, not a guarantee that all earlier records reached disk. An export
failure closes export without a summary; the last counters may therefore be stale.
The capture nonce is a newly generated random 128-bit value, never an identity/replay key.
No host/session/topic/message identifiers, paths, SQL, payloads, keys, tokens, arbitrary
errors, stack traces, request sizes or caller-provided strings. Reject unknown properties
in the exporter schema. Build version must match a bounded release-version grammar,
otherwise use `unknown`.

All counters saturate at the largest safe integer; disable capture before ordinals or
sequence numbers could repeat. Use drop-new on a full ring so already captured phase starts
survive. A separate fixed metadata slot contains saturating `dropped_full`, `dropped_depth`,
`dropped_budget`, `dropped_export`, `dropped_oversize` and `recorder_faults` counters
(exported as `budget`, `export`, `oversize` and `faults`; full/depth omit the prefix too).
No per-method maps or
per-request queues. Sequence numbers advance on attempted admission so gaps are visible.

Export at most once per second via an unref'ed timer, at most 64 records per drain, with
one asynchronous write outstanding. A JSONL record is at most 512 encoded bytes; the
single serialized batch is at most 32 KiB, in addition to the 128-KiB ring. Reject oversize
records, incrementing `oversize`, never truncate JSON. This includes framing newline bytes.
Each variant, including the maximum-width counter/summary values, must fit the 512-byte cap
in schema fixtures; compact field names above make this feasible. A serialization failure
is `faults`, distinct from an oversize encoded record. Avoid speculative serialization of
an entire ring. Each drain reserves one of its 64 record slots for counters and, when due,
one for an anchor: at most 63 or 62 phase records respectively. Header is a separate single
record write; final summary is one record <=512 bytes within the reserved 1-KiB allowance,
not an extra unbounded batch. While a write is stalled,
the ring fills and drops; do not queue another promise, batch or retry. No synchronous file
write, fsync, logging fallback, SQLite write or RPC operation is allowed for diagnostics.
Async export still creates disk pressure and shares the Node I/O pool; it is not free.

This first design is explicitly a low-load diagnostic: full capture, not per-event or
per-dispatch sampling, with proposed qualification limited to 1 and 2 RPC/second. The
drain is a conservative resource ceiling, not a qualified useful throughput: a typical
transactional request can generate about 18 phase records, whereas ordinary drains remove
at most 63 per second. Even 5 requests/second can outpace that drain; at 10 requests/second,
a 1,024-slot ring can fill in roughly nine seconds. Exact production mix is unknown.
Drop-new preserves early starts but can discard every marker around a later incident;
drop counters alone do not make such a capture useful. Production enablement is gated on
the low-load sustained coverage test below, independently of performance/overhead acceptance.
Higher or unknown loads are excluded; this proposal does not solve diagnostics for busy
incidents. If low-load qualification fails, do not enable it merely because memory bounds
hold. Higher-load diagnostics require a separate design for measured bounded capacity or
whole-dispatch sampling that retains nested transaction intervals. Do not silently raise
caps or add selective event sampling.

Proposed capture ceilings are one hour and 8 MiB total written/reserved bytes including
header and summary. Reserve 1 KiB of that total for one final summary. Check duration at
every record admission as well as each drain, using monotonic time; a blocked timer cannot
extend the collection window after execution resumes. Byte budgeting includes the currently
outstanding batch. At either cap stop new capture, discard pending data with a count and
attempt the bounded summary only once after any outstanding write settles. A permanently
stalled write or process death can prevent this summary; absence is explicit incomplete
evidence. Do not promise durable or final drop counts after a crash. There is no rotation,
automatic restart, gzip worker, retry queue or history retention service in this increment.

## Enablement and lifecycle

Default is disabled: no ring, nonce, diagnostic timer, file or clock reads on phase paths.
Standalone opt-in requires explicit startup configuration `KOM_HUB_PHASE_DIAGNOSTICS=1`
plus `KOM_HUB_PHASE_DIAGNOSTICS_FILE` naming a new private output file outside the source
tree and database files. These names are proposed interfaces. No dynamic HTTP/MCP toggle.
The operator creates a private directory beforehand; asynchronous exclusive creation with
0600 permissions must reject existing files/symlinks and unsuitable directories. Open or
configuration failure disables diagnostics while the hub continues normal startup, using
at most one static stderr warning with no path or error text. Do not print environment values.
Startup does not wait for diagnostic I/O before listening; capture becomes active only after
the header is successfully written. Export failure has at most one static stderr warning
per capture; never an unbounded warning loop.

Cap expiry disables capture until the next explicit enabled launch. Stopping the hub stops
admission and cancels the timer; request one best-effort drain/summary without awaiting it
in server close. Domain `server.close` callbacks and domain resource teardown must not
depend on exporter promises. This preserves server-close semantics, not natural process
exit timing: active asynchronous filesystem requests can keep Node alive despite an
unref'ed timer and an unawaited promise. Startup open/header requests, writes and handle
close may all extend natural process lifetime when the filesystem is slow or stuck.
This is an explicit opt-in limitation, with no bounded-exit guarantee during a permanent
OS I/O stall. Do not add forced process exit, change signal policy or introduce a worker
to conceal it. Operators must account for the existing service manager's stop policy.
If an async write remains outstanding, do not submit another write or block close waiting
for it; late callbacks only update owned diagnostic state and close the diagnostic handle.
Stopping during startup marks capture closed; a late open only closes its handle and never
starts header/capture. OS-level process termination may lose the tail. Operator disables the environment setting
for subsequent launches and removes private artifacts according to their retention policy;
this design adds no auto-delete task. Restart/collection on a live service needs the normal
maintenance authorization and announcement; authoring this design performs neither.

## Clocks, correlation and blocked-thread limitations

Use a dedicated monotonic clock, such as `process.hrtime.bigint`, for phase timestamps and
durations. Take paired wall/monotonic anchors in the header and every 60 seconds during
drain, with bounded before/after monotonic readings to expose anchor sampling uncertainty.
Clock anchors consume ordinary export budget. Wall-clock jumps create new segments; never
subtract wall times to calculate phase duration. Do not compare monotonic epochs across
processes or Windows/WSL. CPU scheduling and GC are included in elapsed phase intervals.

An external collector records request start/end, timeout threshold, HTTP result, UTC and
its own monotonic elapsed duration, version, container/host PID mapping and verified process
birth. Join capture nonce/PID and start anchor to that verified lifetime; PID alone is
insufficient. For cross-host analysis retain measured clock offset/uncertainty; overlapping
uncertain windows are correlation only. The unchanged unauthenticated 401 probe tests
transport progress without requiring SQLite but does not test mutation availability.
Use an independently bounded collector and private raw evidence; publish sanitized,
versioned observations in `spikes/RESULTS.md` only after execution.

A phase-enter is only an in-memory write until drained. When SQLite blocks the thread,
the timer, HTTP handler, phase exit and exporter scheduling all stop. After recovery, a
paired interval may overlap external failed probes; it cannot identify the underlying disk
issuer or distinguish lock/fsync/checkpoint time within COMMIT. A crash can lose both
markers. No live last-phase endpoint or current-stall visibility is promised. A separately
sampled shared-memory marker could improve that property, but is deferred with its own
sampler lifecycle/ordering review. Missing evidence means unknown, never idle or healthy.

## Acceptance and implementation gates

The following are future implementation tests, not executed checks:

1. Run identical synthetic mutation/read/notification/malformed-frame fixtures with capture
   disabled, enabled and deliberately faulting. Compare byte-identical RPC output, thrown
   object identity at direct boundaries, database rows/sequences, board versions/history,
   membership checks, replay results, receipts and event order. Include response loss after
   commit and same-key replay. No extra delivery/receipt or author sequence is allowed.
2. Inject deterministic clock advances and operation faults at BEGIN/body/COMMIT/ROLLBACK,
   serialization and send submission. Assert phase nesting and terminal categories, including
   BEGIN failure without rollback and rollback failure preserving the chosen baseline error.
   Verify finally cleanup and reentrant dispatch restoration/depth suppression.
   A successful invocation returning an unserializable result must yield invoke-ok,
   encode-throw, then existing error-response encoding and the same wire error as baseline.
   Test throwing RPC `onError` for both requests and notifications, primary-send failure,
   fallback-send failure and throwing `onConnectionError`: compare unchanged callbacks,
   returns/throws and actual send attempts with diagnostics disabled/enabled/faulting.
   Assert the ordinal survives dispatch throw and correlates fallback encoding/submission;
   normally completed notifications must still produce neither encoding nor submission.
3. Throw from recorder entry, exit, clock and finalizer; throw/reject/stall the deferred sink.
   Verify RPC completion remains unchanged, no unhandled rejection, no second outstanding
   write, no normal error-reporter invocation by diagnostics and healthy independent calls.
4. Drive more than 1,024 records without draining. Verify fixed allocation limits, drop-new,
   sequence gaps and saturating counters; test oversize record rejection, eight-level depth,
   one-hour admission expiry even when the timer is blocked, and the complete 8-MiB accounting
   including outstanding bytes and final summary. Shutdown during stalled export must not
   wait on diagnostic promises; late callbacks cannot access closed domain resources.
   Add an isolated child-process test using the real exporter on a disposable filesystem:
   observe close and natural exit during startup open/header, an ordinary bounded write and
   finalization, retaining elapsed times and a parent watchdog for fixture cleanup. Controlled
   delayed-I/O tests must distinguish timely domain close from later natural exit. Passing
   bounded-I/O cases cannot prove bounded process exit for a permanent OS filesystem stall;
   a watchdog kill is test cleanup, never a new production forced-exit policy.
5. Put secret canaries in payloads, unknown method names, SQL exceptions, paths, headers and
   request IDs. Parse every output record against the closed schema and assert no canary,
   unexpected key or value appears. Check disabled mode creates no resources; exclusive
   output creation rejects symlinks/existing files; unavailable output leaves RPCs usable.
6. In a disposable process, inject bounded synchronous delays separately at BEGIN/body/COMMIT
   and correlate external 401 timeouts with recovered records and verified process birth.
   Kill a stalled process to demonstrate missing-tail uncertainty. Simulate wall-clock jumps,
   PID reuse and host offset uncertainty; analysis must reject ambiguous lifetime joins.
7. Compare interleaved enabled/disabled runs of the same isolated send/replay/read/board mix
   on Node 26.13.0, retaining first-attempt results, throughput, p50/p95/p99 latency, CPU,
   RSS and exported bytes. Proposed budget: <=5% median throughput loss and <=10% p95
   latency increase across five paired runs; unresolved noise is inconclusive, not a pass.
   Inspect p99 regressions separately. No hook timeout relaxation or benchmark against
   production data. The memory/pending-I/O caps are strict regardless of timing results.
8. Qualify useful evidence at sustained 1 and 2 RPC/second, each for five minutes, using
   a documented mixed workload and a separate all-transactional case. Use an independent
   client with fixed 1,000/500-ms arrival spacing, no catch-up bursts or retries; record
   offered/received rate and any missed arrivals. Mix changes or additional traffic count
   toward this aggregate rate. Retain per-method counts, attempted/exported records, drop
   reasons, ring occupancy, exporter lag and paired interval coverage. At 2 RPC/second and
   18 records/request, 300 seconds produces 10,800 records: at 512 bytes each, 5,529,600
   bytes, plus at most 300 counter records, five anchors, header and summary (<=157,184
   bytes). This is below 8 MiB. Measure actual phase counts; more than this fixture's
   event density requires explicit recalculation rather than silently exhausting the cap.
   Inject ten 250-ms synchronous stalls per rate/mix at ten-second spacing after 60 seconds
   of sustained traffic, rotating BEGIN/body/COMMIT; keep arrival pacing independent of
   responses. Independently record injection/probe windows, never production payloads.
   Require >=95% complete dispatch and BEGIN/body/COMMIT interval pairs for completed
   transactions over the window, and paired intervals containing all ten injected stalls
   within two successful drain ticks after each recovery. Report non-transactional coverage
   separately and exclude deliberately failed phases only with explicit failure accounting.
   Each cell has a fresh capture/file; output caps include metadata and finalization.
9. Characterize overload separately at 5, 10 and 50 RPC/second using fixed 200/100/20-ms
   arrival spacing, the same mixes and five-minute windows, without retries or catch-up
   bursts. Inject ten 250-ms stalls at ten-second spacing after 60 seconds and observed
   saturation (record a cell as unsaturated if saturation never occurs). Require bounded
   memory/pending I/O/output, accurate observed loss counters and unchanged domain outcomes;
   report interval/stall coverage but do not impose the low-load >=95%/all-ten threshold.
   These are overload safety characterizations, never qualification for useful capture at
   those rates. Production opt-in requires measured peak rate, arrival burstiness and
   event/transaction mix covered by a passing low-load cell; higher, burstier or unknown
   workloads are excluded. No useful busy-incident coverage is claimed. A separate design
   is required for higher load; timing/overhead success cannot waive this scope restriction.

Before implementation, review this design and ADR, reconcile any independently repaired
transaction error contract, and record the diagnostic observation contract in DESIGN §19.
No wire/schema migration is expected; keep PROTOCOL and executable schemas unchanged unless
review discovers an actual interface change. Implementation must run `pnpm -r build`,
`pnpm -r typecheck`, `pnpm -r test` in that order; run `pnpm release:check` for packaging.
This docs-only design does not warrant documentation-only tests. Production enablement and
any worker experiment remain separate gates. All current day-long, subnet, reboot and native
vendor acceptance limitations remain open.
