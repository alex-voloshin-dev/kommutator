---
type: review
feature: storage-phase-diagnostics
status: draft
review_decision: revise
date: 2026-12-02
---

# Implementation review, round 1

Verdict: **changes**. This aggregates the independent findings relayed by the
orchestrator and the external reviewer output inspected at
`/tmp/kom-storage-phase-external.log`. It does not claim re-review or release approval.

- External major: overhead comparison could accept two disabled runs, failed exits
  and incomplete request accounting. Require opposite modes, successful exits, exact
  completed workload accounting, actual matching method cycles, finite latency/resource
  measures, and an active, validated, completed enabled capture. Added negative fixtures.
- Independent: overload analysis did not validate collected domain state or measured
  observer bounds/losses. Harness now validates replay/read/CAS responses and compares
  independent expected sets against final database messages, receipt states, sequences
  and board history. Counts phase admissions/full losses/discards and actual pending
  sink calls; analyzer reconciles terminal counters, sequence set and resource ceilings.
- Independent: duplicate pairs and impossible totals could inflate coverage. Reject
  duplicate starts/ends/sequences and totals exceeding independent denominators; removed
  coverage clamping. Preserve explicitly unsaturated overload classification.
- Independent: a wall jump discovered at the next anchor could falsely correlate an
  earlier stall. Mark the intervening conflicting segment unknown, also rejecting
  unbracketed tails/cross-boundary intervals; added analyzer-level probe/stall fixture.
- Metadata sequencing: document that drain metadata may precede older pending phase
  records. Only complete terminal sequence-set gaps are considered losses.

`af.py review-decision --verdict changes --iteration 1 --gate-green no` returned
`revise`. Changes are confined to qualification tools/tests and their documentation;
production runtime code is unchanged in this revision. Eight analyzer tests passed.
Three-second mixed and transactional 2-RPC/s smoke runs completed with valid domain,
loss and resource accounting. A three-second 50-RPC/s mixed smoke preserved 150/150
outcomes and accounted for 1,194 full-ring losses plus 855 shutdown discards. These
short fixtures are not sustained qualification. Independent round-2 review and all
300-second cells/five overhead pairs remain required; no production capture occurred.
