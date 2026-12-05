# Native foundation review — round 2

Verdict: source review approved; platform execution and full qualification pending.

Independent correctness/security review and external code review examined the standalone
Node-API process-witness/lifetime-lease implementation. The external second round returned
`approve` with no findings. Independent security re-review also approved. Linux independent
QA strengthened behavior coverage and passed 15 tests; see [QA](qa.md).

The first round identified a Windows drive-root validation bypass: `C:\\` was reduced to
`C:` and skipped private-directory validation. The revised code rejects roots before any
lock creation; a native regression checks existing root-lock state is unchanged. Linux
control zombie states are now dead rather than live. Native callbacks check Node-API
statuses, contain C++ exceptions and use RAII so failed wrapping/allocation does not leak
OS resources or capacity. The suspected macOS zombie defect was not established: the
inspected `proc_pidinfo` path excludes zombies. These are distinct findings, not proof
of every target's execution.

Initial Linux tests had an empty-directory cleanup fixture failure (`rmSync`/EISDIR);
`rmdirSync` corrected that fixture. Subsequent focused and independent QA passes do not
hide the first result. Windows/macOS CI, standard-user isolation and real vendor sessions
remain required. No production integration, runtime/schema bump or release is included.

## Isolated Windows denial harness follow-up

Independent security/correctness and external code review approved the test-only console
harness. The extracted Observation/Process block is byte-equivalent to its prior production
implementation; ordinary Node-API wrapper tests remain in the Windows suite. Only native
OS logic executes under restricted thread impersonation; exact context restoration precedes
output. Failed cleanup/restoration cannot produce a passing result. Independent Linux QA
rebuilt the addon and passed all 15 tests without skips.

The failed alternate-token launcher is replaced by a strict native denial fixture, not an
assertion skip. Earlier errors and their unexplained cause remain in qa.md. Hosted MSVC and
Windows execution of this candidate are still pending. This fixture does not exercise the
exported Node-API denial wrapper under impersonation or establish ordinary-user isolation.
