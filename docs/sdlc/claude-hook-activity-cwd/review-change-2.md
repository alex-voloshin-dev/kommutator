---
type: review
feature: claude-hook-activity-cwd
status: draft
review_decision: proceed
---
# Hook activity cwd review

Architecture passed independent skeptical/security review and external review.
Independent correctness/security reviewers approved the three-line runtime change
and 14-case fixture; external code review also approved without findings. QA added
two cases and strengthened two existing ones, then passed ordered build/typecheck
and 993 tests. Correctness review of that delta approved; final external review of
the integrated QA delta remains pending. No reviewer is credited with personally
executing tests unless stated by its QA record.

The narrow projection preserves fresh assertions and all existing daemon identity,
process birth, generation, retirement, context, receipt and policy checks. Actual
activity-directory integration conflicts remain checked. The original remote
report is not retrospectively attributed to this controlled reproduction.

The final external snapshot review returned changes: the version bump was present
but newly generated hosted catalogs were not yet included in that snapshot. This
finding is valid for that supplied diff. Packaging regenerated matching 0.19.2
catalogs, metadata and launcher; a complete packaged diff has been submitted for
review. This was not a runtime authority finding. Full release qualification is
still running; no publication is authorized by a pending result.

The packaged integrated diff was independently re-reviewed and approved without
findings. Full local release qualification passed: 993 workspace and 163 script
tests, audit, export integrity, clean-PATH smoke and synthetic exported E2E.
The invalid incomplete snapshot is retained as a review failure, not erased.
