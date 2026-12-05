# Shared-source hub — source review round 2

Source verdict: approve. Independent correctness and security reviews and the external
code lens approved the final ordinary-only cleanup and notification eligibility delta.
The first round's findings were a fail-open helper edge for an unbound peer/missing row
(not reachable from current delivery subscribers) and cleanup schema-9 incompatibility.
The helper now refuses that combination. Cleanup permits schema-9 ordinary records only,
using stable provenance checks that reject shared and unknown authors/recipients before
backup or mutation; existing closure, fingerprint/CAS, replay fences and transactions remain.

The first hosted packaging gate confirmed the cleanup incompatibility and an inaccurate
schema-5 fixture; both are fixed and their failures are retained in implementation.md.
Independent QA strengthened mixed-recipient negotiation/replay/receipt tests and corrupt
recipient cleanup refusal. Focused hub tests62/62, cleanup17/17 and hub typecheck passed.
Its initial expectation/setup mistakes are retained in qa.md. Production code was not
changed by QA. Earlier local hook timeouts remain unexplained.

The engineer's final ordered build/typecheck and1123 workspace tests, plus166 script tests,
passed before the additional QA test. Full exact-head hosted packaging is still required;
source approval does not by itself qualify this increment or native Desktop support.
No production cleanup, installation, service or configuration changes were made.
