# Historical-address disposition implementation

Status: implemented, unreleased. No production row was disposed or resent.

The local disposition preview validates retained send messages with the historical
`Message` schema instead of the new-admission `OutboundMessage` address refinement.
The strict outer envelope, replay UUID, owner and observation association, bounded
fields, revision/CAS, transactional audit and in-flight/waiter fences remain in force.
New sends still use `OutboundMessage`; this change does not admit invalid new addresses.
The CLI now names `work-reconciled` as the only accepted disposition reason.

Four synthetic baseline cases failed on the unchanged implementation, reproducing
refusal of otherwise coherent historical-address records. Regression coverage checks
tracked and untracked records, unchanged raw data/replay keys, restart/idempotency,
no send, invalid unrelated fields, concurrent dispatch and a pending waiter that is
not itself in flight. Operator approval of an exact preview remains required.

The first candidate gate exposed a fixture mistake: `bad` was a valid bounded message
ID. The negative fixture now uses the invalid empty string; validation was not weakened.
The ordered implementation gate then passed build, typecheck and 1,024 workspace tests.
Independent QA added one waiter case; its results and later lifecycle failure are
recorded separately in [qa.md](qa.md). Passing controls do not explain that failure.
No schema, wire, timeout, receipt or delivery-outcome contract changes are included.
