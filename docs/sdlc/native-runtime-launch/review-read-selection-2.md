# N05 read-selection review round 2

Verdict: **approve for an internal source candidate**, subject to hosted
Windows/macOS target CI. No public API,
launch integration or release is authorized by this review.

## Findings retained from round 1

The first correctness/security review found a JS-thread held-handle release,
a JS-thread worker join, an initialization mutex unwind deadlock, and stale
worker-error precedence over deadline/cancellation. QA found missing target
test wiring, a 1 ms timing assumption, a noncanonical Windows fixture path
and late-abort precedence. The first external lens independently returned
`changes` on stale worker-error precedence. Those source defects and test
assumptions were corrected. Later successful checks do not erase the first
findings.

One intermediate local focused test run passed 5/6: the Proxy trap assertion
used a stale emitted `dist/runtime-core.js` because only a no-emit facade
typecheck had run after the source fix. Rebuilding the emitted facade and
rerunning the same safe test passed 6/6; the final source added a seventh
admission test and passed 7/7. The failed run was a build-artifact mismatch,
not evidence that the source guard had executed successfully.

## Round 2 corrections and evidence

The second correctness/security review found missing provisional slot
ownership during reentrant N-API allocation, underreserved Windows prefix
metadata, and N-API allocation while holding two admission/setup mutexes.
The candidate now reserves a provisional Job and fixed credit before retained
capture, uses a 24 MiB/516-handle per-read upper bound, rolls back precisely,
and performs N-API setup outside those mutexes. The reviewer approved the
current internal source. Independent QA approved the same source with safe
focused tests 7/7. No fault-load or denial diagnostics were run locally.

The second external lens approved with a minor fractional-timer issue;
the JS timer now rearms until the original monotonic deadline. A third lens
approved a superseded diff before the reentrancy corrections. The fourth
external lens approved with two minor findings: a relative TS-to-native
deadline could renew the budget, and two-slot N-API argument capture could
silently truncate an extra argument. Both were corrected with an absolute
`process.hrtime.bigint()`/`uv_hrtime()` deadline and expected-plus-one
capture. Round-5 independent correctness/security review and QA approved
the corrected source, with safe focused tests 7/7. The fifth external lens
approved the exact final code with no findings.

Final local ordered workspace build, typecheck and test passed 1,132/1,132.
Native addon build, emitted facade build, no-emit typecheck and safe focused
tests passed 7/7. Hosted Windows/macOS native target CI remains unrun.
