# P02 recovery-contract review, round 3

Verdict: **changes** after the external lens. The fresh independent skeptic
approved the paired DESIGN §19 and N05 design amendments, including the
pre-journaled attempt UUID and fail-closed post-crash state. The external
technical lens returned exit 1 (`changes`) on one verified N03 edge case.

## Verified finding

**Major — exclusive-create conflict after syscall invocation.** N03 can return
`conflict` for a documented destination-exists/no-effect result from the
publication syscall itself. The amendment used `prepublication` correctly but
also said no failure after CAS *submission* could prove noncommit, which would
misclassify that narrow result. A timely proven no-effect conflict can map to
direct `not-created`/`descriptor-conflict`; generic syscall errors remain
uncertain. If cancellation or deadline wins before the submitted operation's
no-effect result reaches the caller, retain the original uncertain attempt and
allow later observation of proven no-child conflict. No automatic retry.

Source: [N03 design](../native-private-profiles/tech-design.md) publication
rules and the external technical review of the round-3 diff. This review did
not run native tests or change an active schema/service.
