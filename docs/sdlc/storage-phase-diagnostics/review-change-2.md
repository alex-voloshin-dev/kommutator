---
type: review
feature: storage-phase-diagnostics
status: draft
review_decision: approve
date: 2026-12-02
---

# Implementation review, round 2

Aggregated verdict: **approve**, with two minor findings addressed before sustained
qualification. The orchestrator relayed internal approval; the external approval and
both findings were inspected at `/tmp/kom-storage-phase-external2.log`. This records
those review results, not approval of the subsequent fixes or production enablement.

1. Records removed by a drain could become uncounted when metadata generation or
   serialization threw before submission. The exporter now tracks unsubmitted records,
   counts their discard before fault finalization, and excludes already-counted oversize
   records. Regressions queue 70 phases, then throw from metadata or encoding, verifying
   all removed/retained losses and unchanged RPC completion.
2. Nominal `received / seconds` throughput was fixed by successful paced accounting,
   making the throughput threshold vacuous. Qualification now retains client monotonic
   offer/completion timestamps and recomputes achieved completion throughput over their
   observed elapsed window. Analyzer independently verifies timestamps, elapsed values,
   schedule and percentiles; a long completion tail can fail the unchanged 5% threshold
   while p95 remains within budget. This is offered-load achieved throughput, not capacity.

Ten analyzer tests passed. Hub build and typecheck passed, followed by 44 focused
exporter/recorder tests against fresh subprocess artifacts.
A scoped third review remains required for these two fixes before any sustained run.
No production capture occurred; original useful-coverage/overload windows, five overhead
pairs, privacy/failure gates and unrelated acceptance limitations remain unchanged.
