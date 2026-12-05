# Compiler-driver correction — review round 1

Verdict: changes required. Independent QA ran the initial 11/11 controls, syntax and diff
checks successfully, but source review identified an incomplete-comparison failure path.
The external review approved with a minor test-strength finding in the retained private
`native-memory-driver-external.log`. Neither result qualifies target execution.

## Findings and response

- The resolved-driver A/B probe deliberately accepts ordinary compiler failure, but its
  original caller ignored `error`/`signal`. Timeout, output overflow or failed spawn could
  therefore be ignored if the selected-driver path subsequently passed. The comparison
  now requires null error/signal and an ordinary integer exit status in 0–255 before the
  selected-driver probe runs. Nonzero ordinary compilation exit remains observation;
  incomplete diagnostics abort the experiment. Commands and output are retained before
  validation. Tests cover ordinary exit 0/1 and timeout, deadline, overflow, missing command,
  signals, missing/null/negative/fractional/out-of-range statuses.
- The original invalid-path test's resolver threw, so it could pass even without validation.
  It now requires the exact validation error and verifies the resolver was never called.

No compiler SDK/include-path/mode override was introduced. ASan gates, production code,
normal native assertions and the first target's Windows success/macOS failure remain intact.
The new local targeted gate passed 12/12 with zero skips; syntax and diff checks passed.
Source is frozen for independent round 2 review before push or target rerun.
