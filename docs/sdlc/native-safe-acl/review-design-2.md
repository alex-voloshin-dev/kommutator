# Native safe ACL design — review round 2

Decision: approve; AF review decision: proceed.

The parent orchestrator reported independent internal approval with no findings. The
completed external log `native-acl-design-external2.log` reports `verdict: approve` and
`(no findings)`; the architect read that log before finalization. The previous round's
findings and corrections remain in [review-design-1.md](review-design-1.md).

The revision supplies full permission-mask checking, bounded external serialization
comparison against a constructed permitted ACL, explicit unknown-bit preservation controls,
precise Linux named-entry uniqueness and current Darwin absence evidence. No private opaque
ACL layout is assumed. Unsupported proof mechanisms retain refusal.

Handoff parsing succeeded. Running AF `review-decision` with approve, iteration 2 and
gate-green yes returned proceed; the design's `review_decision` was then advanced to proceed.
The lifecycle `status` remains draft. This records design approval only: Darwin absence-fix
validation, serializer/unknown-bit controls, Linux/macOS default-chain and second-account
tests, existing N03 concurrency failure and other parent qualification gates remain open.

Delivery is a documentation-only commit for incorporation into existing N03 PR 63, as
directed by the parent. No separate PR, source implementation or production permission
change is part of this phase.
