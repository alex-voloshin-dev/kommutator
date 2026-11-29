---
type: adr
feature: storage-phase-diagnostics
status: proposed
date: 2026-11-29
---

# ADR 001: Gather bounded phase evidence before storage isolation

## Context

The [reviewed research](../hub-storage-isolation/research-brief.md) establishes that hub
HTTP/WS callbacks and synchronous SQLite share a thread. Selected availability failures
overlap observed journal/folio waits, but the historical trigger and I/O issuer remain
unproven. Moving storage immediately would introduce admission, recovery and timeout
contracts without locating the slow phase. No PRD exists; the scoped investigation goals
and assumptions are documented in the [technical design](tech-design.md).

## Decision

Propose optional static dispatch/transaction/reply-submission observations using a fixed
memory ring and a single asynchronous, byte/time-bounded private export lane. Disable by
default; no SQL, application data, identity, paths or arbitrary exceptions in records.
The design fixes memory, pending-write, capture-duration and output limits and exposes
loss through saturating counters. Diagnostic failures must never affect application control
flow or wire results; no arbitrary sink runs inside the observed transaction.

Treat the results as lossy retrospective phase intervals. Correlate them with independently
collected, process-birth-matched availability probes and bounded clock uncertainty. Do not
infer non-commit, read receipt or a universal cause from a phase or its absence. The main
thread cannot export while blocked; crash loss is an accepted explicit limitation.

## Alternatives considered

| Alternative | Value | Reason not selected for this increment |
| --- | --- | --- |
| External probes only | No new hub instrumentation; observes an unresponsive hub independently | Already useful but cannot discriminate BEGIN/body/COMMIT/encoding intervals |
| Event-loop delay histogram only | Small aggregate signal for scheduling stalls | Cannot locate domain phase and reports only after the loop resumes |
| Synchronous per-phase logging or SQL tracing | Easy pre-call output and detailed statements | Blocking output can amplify the suspected problem; SQL/payload leakage and unbounded sinks violate requirements |
| Memory-only ring with manual HTTP dump | No diagnostic disk traffic during normal capture | Dump cannot run during a stall and needs a new authenticated surface; crash loss remains. Retained as the test harness mode |
| Shared-memory marker and separate sampler | Potential fresh phase visibility while hub JS is blocked | Additional lifecycle, memory ordering, process identity and sampler bounds need separate review; choose only if retrospective capture proves insufficient |
| Persistent storage worker/process now | Could keep transport responsive while SQLite waits | Does not accelerate the disk; requires complete transaction ownership, bounded admission, readiness and uncertain-outcome recovery design. Separate isolated experiment remains next |
| Higher busy timeout, weaker durability or checkpoint tuning | Might alter a measured lock/checkpoint bottleneck | No established trigger; could hide latency or weaken guarantees. Not an investigative substitute |

## Consequences

This choice preserves single-thread synchronous transactions, replay authority, sequence
allocation, board CAS, receipt semantics and transport fencing. No schema/protocol bump or
storage-owner move is expected. Observer work and async disk writes still add overhead;
enabled/disabled controls and a stalled-export test are release gates. Bounded loss and a
missing final summary mean evidence may be incomplete. Even complete phase pairs include
scheduler/GC time and cannot identify a physical disk writer. The design cannot guarantee
live stalled-thread phase visibility or durable diagnostics.

An unref'ed drain timer and no awaiting in server close preserve domain close independence,
but outstanding asynchronous filesystem open/write/close requests can extend Node's natural
process lifetime. Accept this explicit opt-in limitation rather than adding another worker
or changing forced-exit/signal policy. Real-exporter child-process tests cover bounded I/O;
they cannot establish a bounded exit under a permanent OS I/O stall. Closed discriminated
record variants and maximum-width fixtures must keep counters, anchors and final summary
inside the same record/batch/capture budgets as phase data.

The initial full-capture drain capacity can saturate even at modest transaction rates,
losing the very interval under investigation. Accept a low-load first increment: useful
coverage qualification is limited to paced 1/2-RPC-per-second cells with explicit interval
and injected-stall thresholds. The 5/10/50-RPC-per-second cells characterize bounded loss
and unchanged outcomes under overload, not useful capture. Production opt-in requires
measured peak rate, burstiness and event mix covered by a passing low-load cell; higher or
unknown loads are excluded. This does not solve busy-incident diagnostics. Higher-load
bounded capacity or whole-dispatch sampling requires a separate design. Bounded memory
and visible loss counters alone are insufficient evidence of investigative usefulness.

Status remains proposed pending skeptical and external review. No runtime instrumentation,
collection enablement, experiment, deploy or availability acceptance is claimed by this ADR.
