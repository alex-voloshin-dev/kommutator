---
type: review
target: "ec41155f02f6f99386890a5ddadac3e08871b589"
iteration: 1
verdict: approve
findings: []
---

# N04 queued terminal fixture review

Scope: test-only diff from `77e51e8` to `ec41155`. This is a static
correctness, integration, security, and portability review. The production
transport and authority code is unchanged. I did not run local native
dynamic, crash, or sanitizer diagnostics.

The child establishes a published pair, an undelivered completed write,
positive client readiness, a charged data completion credit, and a bounded
byte reservation before profile invalidation. Holding the reactor separately
from JS delivery makes the ordering observable: synchronous admission fails
after profile close, no native reaping or credit release occurs while the
reactor is paused, both peer resources are reaped after it resumes, and the
undelivered completion credit remains charged until JS delivery. The write
then rejects with `profile-closed`; both peers and the listener terminate with
that reason; native credits, registry entries, and byte reservations reach
zero. The child must exit normally and emit every positive marker for the
wrapper to pass.

The test-only controls do not alter production authority. The profile close
still applies the existing owner and lifecycle checks. Fixture directory
cleanup follows the existing child-output pattern and operates on the test
child's own private directory. The wrapper skips Linux, where synthetic
transport cannot establish a target-native result.

Node syntax checks of both changed JavaScript files and `git diff --check`
passed. The target test has not been executed in this review. It must run in
hosted macOS and Windows target jobs. The positive readiness and byte ledger
observations do not prove sustained kernel backpressure or release of the
framing facade's separate queued-frame credits; those remain independent N04
gates. A resolved `closed` promise is also a single observable terminal
settlement, not a direct count of every internal close attempt.
