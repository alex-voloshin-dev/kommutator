# Claude authority diagnostics

## Request and assumptions

The direct maintainer request supplies the plan: distinguish local Claude authority
failures without inventing SessionStart authority, altering deadlines, or exposing
private journal values. This is diagnostic improvement, not a claim to fix historical
load-related registration failures. No separate plan or PRD existed.

## Change

The existing reader returns an allowlisted category for missing, ended, malformed,
mismatched, changed or unreadable authority and unavailable process-birth evidence.
The complete existing restart instruction remains. There are no arbitrary error
strings, paths, credentials or vendor IDs in the result. Generation, birth and
retirement revalidation remain; no protocol/schema/runtime or deadline changed.

Early entrypoint failures before delivery imports still may have no hook observation.
No diagnostic filesystem work was inserted ahead of authority publication. Later
hooks and MCP still cannot create missing authority.

## Evidence

- Isolated dependencies installed using Node26.13.0 / pnpm12.18.0 frozen lock.
- Baseline ordered build/typecheck succeeded. Updated missing-authority assertion
  failed against the old reader (11 passed, 1 failed), reproducing loss of category.
- Initial candidate ordered build/typecheck succeeded. Four new diagnostic tests
  failed because their synthetic hello omitted required pid; 19 other tests passed.
  The fixture was corrected; no production validation was weakened.
- Corrected ordered build/typecheck passed. All23 focused tests across
  claude-authority-diagnostics, claude-resume and claude-resume-process passed.
- Process regression holds SessionStart stdin open until the unchanged entrypoint
  deadline exits0 with empty stdout. It verifies no committed authority, missing
  reader reason, no hub registration after subsequent prompt/MCP calls, and recovery
  after a genuine complete SessionStart. The normal temporary <300ms full-process
  limit remains; internal140/90ms timers are unchanged.
- Final explicit no-journal process assertion was followed by a focused lifecycle
  rerun:7/7 passed (/tmp/kom-authority-final-process.log).
- Synthetic tests do not establish which phase failed in the remote report or certify
  real vendor dialogue. Full integrated suite and release qualification belong to
  the maintainer gate, not this isolated implementation report.

Logs: /tmp/kom-authority-baseline-{build,typecheck,test}.log,
/tmp/kom-authority-candidate-{build,typecheck,test}.log and
/tmp/kom-authority-candidate2-{build,typecheck,test}.log.
