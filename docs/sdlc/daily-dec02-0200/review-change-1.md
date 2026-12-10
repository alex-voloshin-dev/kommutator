---
type: review
feature: daily-dec02-0200
status: draft
review_decision: proceed
target: 0.20.0 version metadata and generated private release artifacts
iteration: 1
verdict: approve
findings: []
date: 2026-12-02
---

# Release metadata review

Independent internal review and the external reviewer both returned approve with no
findings. The internal reviewer verified actual archive bytes, sidecars, catalog and
launcher hashes, archived manifests and Node/runtime paths. The external lens reviewed
the complete eleven-file metadata diff. Independent QA verified the actual command logs,
raw scan results, exception applicability and both license-digest payloads; see [QA](qa.md).

The candidate changes version metadata and generated URLs/checksums only. Runtime source,
contracts, schemas, dependency lock and the earlier qualified phase harness are unchanged;
the generated release-version constant intentionally changes. Ordered build/typecheck and
1,084 workspace tests plus full release check with 163 scripts/exported E2E passed.
No redundant sustained qualification was claimed. Source and artifact scan invocation
failures and nonsecret findings remain disclosed rather than called uniformly green.

`af.py review-decision --verdict approve --iteration 1 --gate-green yes` approves the
local preparation gate. This does not waive final committed-head CI, publication-window
policy, anonymous download/clean installations or local deployment verification.
Catalog references must remain unmerged until exact assets are publicly available.
No tag, publication, deployment, capture, queue disposition or resend occurred here.
