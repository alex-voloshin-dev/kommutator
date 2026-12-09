# Native safe ACL design — review round 1

Decision: changes. This record summarizes review results supplied by the parent orchestrator;
the architect did not independently run those review agents.

## Internal review

- Major: requiring zero unknown permission/flag bits lacked an implementable exhaustive
  mechanism. `acl_valid` and known-bit queries cannot prove absence of unknown bits.
  Revised the design to require full permission-mask equality and public bounded external
  serialization equality against a freshly constructed known ACL. Apple's implementations
  were inspected to verify that semantic flags survive export/import; target unknown-bit
  controls and fail-closed behavior on unavailable proof are explicit.
- Minor: ADR evidence still described the absent-ACL failure as unexplained. Updated it to
  the actual `8f82a25` raw probe and kept the separate API correction and policy gates distinct.

## External review

The retained `native-acl-design-external.log` reports approve with one minor finding:
"duplicate tags/qualifiers" could reject distinct named root/current-user entries. Revised
the design to require uniqueness of base tags and named `(tag, numeric qualifier)` pairs.

## Revision status

Only the design and ADR changed; no native code or OS permissions changed. The revised
design remains `review_decision: revise` for independent round 2. Source inspection is not
target qualification; new serialization controls and the separate absence fix still need
actual macOS execution.
