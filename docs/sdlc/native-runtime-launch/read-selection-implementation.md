# N05 internal selection-read candidate

Status: source-only internal candidate. `@kommutator/platform-foundation` does not
export `readSelection`; no runtime activation, selection write, daemon launch,
plugin installation, release, or deployment is included.

## Boundary and ownership

The TypeScript facade starts one monotonic deadline before native admission
(100 ms by default and at maximum, 1 ms minimum), validates own data properties
without invoking Proxy traps, and passes only the remaining budget to the
addon. A late timer is rearmed to the same deadline. Timeout and abort settle
the public Promise without claiming that a blocked native read has completed.

The addon owns exactly two dedicated filesystem workers. Admission reserves a
process operation slot, 24 MiB metadata and 516 handle credits before retaining
profile authority. N03 bounds the held directory chain to 256 components;
516 covers that chain, one overlapping validation chain, and four additional
handles. The retained native scope, never a JS-supplied profile ID, enforces
one read per profile. A missing worker/slot or existing profile read returns
busy without a waiting queue. Any failed capture, collision, or pre-dispatch
deadline releases the provisional credits.

The worker reads the fixed `runtime/selected` record through N04's retained
4 KiB accessor and parses it against the retained profile ID. It releases the
last retained profile authority and directory handles on the worker before
publishing completion. The JS drain keeps the job slot and credits until real
completion, then checks the original deadline, cancellation and the exact
profile instance's permanent atomic liveness token before settlement. A
one-item TSFN wake coalesces completions; each drain scans both slots. Async
environment cleanup joins workers off the JS thread. The addon maps native
errors to the fixed runtime error vocabulary without forwarding arbitrary
path or OS text.

## Qualification and open gates

- Frozen install used Node 26.13.0 and pnpm 12.18.0.
- Native addon build, emitted facade build and no-emit typecheck passed.
- Seven safe focused tests passed locally: missing and present selection,
  writer contention, rejected authority with credit rollback, one-per-profile
  and two-process no-queue admission, ordinary child-process exit, late result,
  abort and option validation.
- Final ordered workspace build, typecheck and tests passed: protocol 53/53,
  hub 304/304, agentd 359/359, CLI 416/416 (1,132 total).
- Independent correctness/security review and QA found and verified fixes
  for worker ownership, JS-thread joins, init-failure mutex unwind, deadline
  precedence, Proxy traps and target CI wiring. A second review approved the
  final credit ordering and reentrancy fixes; final QA passed 7/7.
- The first external code lens returned `changes` on stale worker-error
  precedence. The second returned `approve` with a minor timer-rounding
  finding. The third approved a superseded diff. The fourth approved with
  minor absolute-deadline and native-arity findings. All were fixed; the
  fifth lens approved the final code with no findings.
- The GitHub native-foundation workflow now runs the safe read test on Linux,
  macOS ARM64 and Windows x64, but those jobs have not run for this branch.
  No local native fault, denial, saturation, sanitizer or crash diagnostics
  were run. There is no claim of real vendor-session or daemon behavior.
