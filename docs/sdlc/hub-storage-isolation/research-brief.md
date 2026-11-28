---
type: research-brief
feature: hub-storage-isolation
status: draft
date: 2026-11-28
review_decision: proceed
sources:
  - "packages/hub/src/context.ts"
  - "https://github.com/alex-voloshin-dev/kommutator/releases/tag/v0.19.0"
  - "packages/hub/src/server.ts"
  - "docs/sdlc/storage-correlation/incident.md"
  - "https://nodejs.org/download/release/v26.13.0/docs/api/sqlite.html"
  - "https://nodejs.org/download/release/v26.13.0/docs/api/worker_threads.html"
  - "https://nodejs.org/download/release/v26.13.0/docs/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions"
  - "https://sqlite.org/c3ref/busy_timeout.html"
  - "https://docs.kernel.org/filesystems/proc.html"
  - "https://sqlite.org/wal.html"
  - "https://sqlite.org/pragma.html#pragma_synchronous"
  - "https://learn.microsoft.com/en-us/previous-versions/aa394323(v=vs.85)"
  - "https://learn.microsoft.com/en-us/windows-hardware/test/wpt/optimizing-performance-and-responsiveness-exercise-2"
---
# Hub storage stalls: evidence and safe next experiments

## Question and recommendation

How can Kommutator identify and contain hub stalls without losing transaction,
replay or receipt guarantees? Recommend bounded phase evidence first, followed by
an isolated single-storage-owner experiment. Do not ship a worker architecture as
an assumed disk fix or change kernel/durability settings on the current evidence.
This is a research recommendation, not a completed implementation or rollout.

The internal track mapped source/invariants. The external track checked primary
Node, SQLite and Microsoft documentation on 2026-11-28. Root verified the transaction
and dispatch paths and reconciled the evidence limits below.

## What the source establishes

The standalone hub opens one synchronous database in `src/index.ts:18–19` and
`src/db.ts:33–39`. HTTP auth/401 (`src/server.ts:64–65`), WS dispatch
(`src/server.ts:121–133`) and domain handlers (`src/rpc.ts:101–109`) share the server
thread. `src/context.ts:76–85` executes BEGIN IMMEDIATE, body and COMMIT synchronously.
Paths in this paragraph are relative to `packages/hub/` at tag 0.19.0,
commit 306e705c1369abd39c9bf62df81f0987e8e4c1e4. The
[public release](https://github.com/alex-voloshin-dev/kommutator/releases/tag/v0.19.0)
was published at 19:37:36 UTC on November28. The roadmap/release report in that
immutable source snapshot still records its earlier pre-publication candidate
state; that historical wording does not mean publication is still pending.
Local deployment was still pending when this brief was written.

**Inference:** if one of those database calls waits, the same thread cannot process
an independent HTTP callback, even when that callback needs no database access.
This mechanism is consistent with failed 401 probes; it does not attribute every
historical failure to SQLite. Node's pinned API executes synchronously; renaming
DatabaseSync to its current Database alias would not change that property.
[Node SQLite](https://nodejs.org/download/release/v26.13.0/docs/api/sqlite.html)

Recorded journal/folio waits and backing-disk samples establish selected stalled
intervals, not a universal root cause or I/O issuer. The first November28 process
sample had ten successful probes and therefore cannot explain previous failures.
See [incident](../storage-correlation/incident.md) and
[bounded sample](../../../spikes/evidence/2026-11-28-process-io-observation.json).
A [fixed prefix](../../../spikes/evidence/2026-11-28-pre-cutover-storage-prefix.json)
of a later ongoing collection records two more birth-matched journal-wait timeouts.
The nearest Linux sample to the first failed probe reports a Codex write_bytes
increment of 1,026,494,464 bytes and is 0.002995 seconds after probe start. The
nearest sample to the second contains two Codex-named entries reporting 708,608
and 507,904 bytes, and is 1.094206 seconds before probe start. The public excerpt
omits process lifetime identifiers, so cross-sample process identity is not
established by that excerpt. Coverage is partial and these are sampled
deltas, not a complete interval trace. Write activity during the second timeout
remains unestablished. This is a lead, not causal attribution or acceptance.

## Options and limitations

| Option | Expected value | Limits and decision |
| --- | --- | --- |
| Bounded static transaction/dispatch phase evidence | Distinguish BEGIN, body, COMMIT and response delays; preserve original failures | Recommended next implementation. No SQL, payloads, arbitrary error strings or synchronous diagnostic disk writes. A timer on the blocked thread cannot report until it resumes; pair with an external probe or separately sampled bounded marker. |
| One persistent storage worker | Inference: transport can progress while synchronous storage waits | Experiment only. Does not speed the backing disk or establish mutation availability. Keep the complete transaction and all database-dependent APIs in one owner; bounded admission and separate storage readiness are mandatory. |
| Separate storage process | Inference: additional failure separation | More IPC/recovery complexity while sharing the disk. Worker death or timeout does not prove non-commit. Requires a new recovery design. |
| Increase busy timeout, lower durability or tune checkpoints immediately | No demonstrated benefit for the observed trigger | Reject as an ungrounded production change. Lock wait and storage wait are different; committed-data guarantees must remain. |

Node workers execute JS separately but are not generally an I/O acceleration
mechanism. Their termination is not a SQLite cancellation/rollback contract.
[Worker threads](https://nodejs.org/download/release/v26.13.0/docs/api/worker_threads.html)
Event-loop histograms can supplement phase timings, but sampling still needs the
loop to make progress. [Perf hooks](https://nodejs.org/download/release/v26.13.0/docs/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions)

SQLite busy timeout governs the lock handler, not arbitrary filesystem sync latency.
[Busy timeout](https://sqlite.org/c3ref/busy_timeout.html) WAL retains a single writer;
a commit can also perform an automatic checkpoint. These are candidate phases to
measure, not proven incident causes. [WAL](https://sqlite.org/wal.html) Lowering
synchronous mode can change power-loss durability; do not do it to hide failures.
[Synchronous pragma](https://sqlite.org/pragma.html#pragma_synchronous)
`packages/hub/schema.sql:5` configures WAL when the schema is executed during
creation; `packages/hub/src/db.ts:33–39` opens existing databases without setting
every effective pragma. Source inspection alone does not establish values on the
live connection.

## Invariants and experiment gates

1. Preserve transaction-scoped author/membership/replay checks, recipient snapshots,
   message/delivery inserts and sequence advancement (`routing.ts:170–231`).
2. Preserve board replay/CAS/history in one transaction (`board.ts:38–68`), post-commit
   notifications (`routing.ts:233–250`, `board.ts:69`), committed receipts and resync
   snapshots (`inbox.ts:54–110`, `inbox.ts:171–201`).
3. Preserve replacement-host connection fencing (`server.ts:125–131`). Introducing
   awaits changes the race surface and needs explicit revalidation at the new boundary.
4. On isolated synthetic data, inject bounded stalls at BEGIN/body/COMMIT; compare
   baseline and worker transport responsiveness separately from mutation completion.
5. Test bounded queue rejection, lost response after commit, worker failure, disconnect,
   host replacement and shutdown. Original replay keys must prevent duplicate effects;
   no extra receipt or sequence consumption and no CAS-history corruption are allowed.
6. A responsive liveness endpoint must not claim storage readiness. No automatic resend
   or success inference follows a timeout. These experiments have not run yet.

The current transaction helper attempts rollback before rethrowing the original
error. Reproduce whether rollback failure hides primary evidence before changing it;
this source risk is not an established historical trigger.

## Attribution discipline

Linux `/proc/<pid>/io` write_bytes is accounted at page-dirtying time; truncation
can cancel eventual writeout. The current collector did not retain
cancelled_write_bytes, so the reported increment is not completed physical I/O.
[Kernel proc accounting](https://docs.kernel.org/filesystems/proc.html#proc-pid-io-display-the-io-accounting-fields)


Microsoft Process I/O counters include file, network and device traffic. A high
process rate is not proof of physical VHD writes, and PID reuse needs lifetime
validation. [Process counters](https://learn.microsoft.com/en-us/previous-versions/aa394323(v=vs.85))
The [recorded collector limitation](../../../spikes/evidence/2026-11-28-pre-cutover-storage-prefix.json)
is that duplicate instance-name groups produced arrays, invalidating its process
ranking. Independently recorded physical-disk samples are
still usable after status checks. Preserve this limitation and correct the collector
before drawing process-level conclusions.

WPA Disk Usage can expose process/path, read/write/flush and service/queue timing.
A later bounded trace may be more informative, but privileges, overhead, host/guest
clock offset and private path handling must be assessed first. Virtualization may
still obscure which guest request caused a host write.
[WPA disk analysis](https://learn.microsoft.com/en-us/windows-hardware/test/wpt/optimizing-performance-and-responsiveness-exercise-2)

## Next phase

Specify bounded, privacy-preserving phase instrumentation and its failure semantics
first. Then design a separate isolated worker experiment against the invariants above.
Do not call transport isolation an availability repair until mutation outcomes,
backpressure and failure behavior are qualified. Existing issue22 and native/platform/
day-long gates remain open; the 0.19.0 disposition release does not close them.
