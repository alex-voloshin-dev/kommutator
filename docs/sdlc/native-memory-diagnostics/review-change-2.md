---
type: review
target: native-memory-diagnostics
iteration: 2
verdict: approve
status: approved
findings: []
---

# Native memory diagnostics — review round 2

Independent internal review and external review both approve the corrected diagnostic
source. The external result is retained privately as `native-memory-external-review2.log`.
The round-1 major descendant-report finding and first failing synthetic control remain
recorded in [round 1](review-change-1.md).

The correction adds stage-specific inherited ASan report paths, bounded report collection,
fail-closed real-stage report rejection and a ready-then-fault child whose parent exits zero.
Expected canary reports are isolated from ordinary stage reports. No production code,
ordinary native fixture assertions, timeouts or security settings changed.

[Independent QA](qa.md) approves the diagnostic scope: 9/9 controls passed with zero skips,
including its additional asynchronous output bounds and stage-directory reuse/isolation
checks. These controls do not substitute for an actual Windows/macOS ASan run.

Approval is for committing the opt-in diagnostic workflow and obtaining normal source CI.
No target memory qualification, native vendor support, release or production deployment is
claimed. Manual workflow dispatch remains unchanged; if GitHub requires the workflow to be
on the default branch, first merge the source-qualified diagnostic PR, then run the target
experiment. Do not add automatic triggers merely to bypass that platform requirement.

AF `review-decision --verdict approve --iteration 2 --gate-green yes` returned `proceed`
for this declared diagnostic scope.
