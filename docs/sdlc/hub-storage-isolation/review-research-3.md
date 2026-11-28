---
type: review
feature: hub-storage-isolation
verdict: approve
findings: []
---
# Research review, final round

Internal skeptic approved with minor evidence-register/collector-citation findings;
root added the versioned RESULTS entry and explicitly attributed the recorded
collector defect. External round1 requested changes: smaller nearest-sample writes
did not establish absence during the second timeout, publication evidence needed
reconciliation with historical candidate docs, and repository WAL setup needed a
source citation. Root verified and corrected them.

External round2 found that a same-process comparison exceeded the public excerpt,
which omits lifetime identifiers and contains two Codex-named entries. The brief
now reports both increments/offsets and leaves cross-sample identity and actual
write activity during the second timeout unestablished by that excerpt. Kernel
page-dirtying/cancelled-write limitations are explicit. These findings concerned
research wording, not the already-qualified runtime release.

External round3 approves without findings. Root checked that the recommendation
remains bounded phase evidence first, followed by a separate synthetic storage-owner
experiment; no claim of repaired disk latency or identified physical I/O issuer.
Handoff validation succeeds. No runtime edits, build or production experiment was
performed by this research phase. Existing collections remain observations only.
