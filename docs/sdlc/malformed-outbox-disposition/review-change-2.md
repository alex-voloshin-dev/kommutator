# Code review, round 2

Final verdict: approve. Independent QA passed; review-decision returned proceed.

Independent correctness/security review verified that historical Message relaxes
only address syntax and leaves envelope, replay, owner, observation, raw revision,
transactional audit, request replay, in-flight/waiter and CLI checks unchanged.
New admission still uses OutboundMessage. No schema, wire, receipt or outcome change.
Tracked/untracked preservation, no-send and restart tests cover the proposed path.

External round 1 found a test error: message ID `bad` is valid under the existing
bounded-string contract. The initial candidate suite exposed the same defect.
Changed the negative fixture to the invalid empty string; no production validator
or expected refusal was weakened. External round 2 approved with no findings.
The baseline four-case refusal and first candidate failure remain preserved.
Final ordered build/typecheck and 1,024 workspace tests passed, including 49
disposition cases. These checks do not authorize any production-row disposition.

Independent QA added a waiter-only regression; scoped internal and external reviews
approved it. Final qualification passed 1,025 workspace tests, 163 script tests and
export/smoke/E2E. The first QA full gate failed an unchanged lifecycle registration
case, preserved with its diagnostic control in qa.md; its cause remains unknown.
No production disposition is authorized by these results.
