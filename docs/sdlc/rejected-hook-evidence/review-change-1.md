# Review: rejected-hook diagnostic process contract

Verdict: approve. Base: `6dd40f7b7d1f7372f573b7cf0a0fd08c6ec4a7e6`.

## Independent correctness and security review

No findings. The process fixture preserves exact `ipc.hello`, exit 0, empty
stdout, the existing 300 ms full-process limit, and privacy checks. Retained
observations cannot report success; rejected terminal records must carry the
precise static reason and phase. The stalled variant requires both its fixed
marker and empty observations. The preload remains bounded to exact temporary
home prefixes, invocations and numeric observation files opened for truncation.

Completed-run tests independently require exactly one sanitized terminal record
for SessionStart and UserPromptSubmit, no output or spawn, and one close. The
controlled baseline failed the former mandatory-terminal assertion only after
its earlier protocol/output/budget assertions passed. This proves a reachable
contract mismatch, not the historical filesystem timing or cause of other IPC
failures.

## External review and deterministic checks

The external review lens returned `approve`, no findings (exit 0). Ordered
build/typecheck and 995 workspace tests passed; 13 focused tests passed.
No production behavior, timer, receipt or identity rule changed. Independent
packaging QA is recorded separately in `qa.md` and must pass before merge.
