# Claude plugin activity cwd implementation

## Change

`runHook` now projects the verified SessionStart cwd into the fresh hello for
non-SessionStart Claude plugin hooks, beside the existing generation projection.
Current PID/PPID, conversation, explicit project, endpoint/token and permission/policy
fields remain intact. SessionEnd uses its captured pre-retirement record. Manual,
Codex, SessionStart, payload-scoped conflict inspection and all daemon fences remain
unchanged. No schema, version, timer, retry or authority-reader changes were made.

The approved contract was recorded in DESIGN §19 before implementation. Design
review evidence is in `tech-design.md`; those approvals do not substitute for the
pending implementation review and QA.

## Baseline and focused checks

Dedicated worktree: `investigate/claude-hook-activity-cwd`, based on `09f086b`.
Node 26.13.0 and pnpm 12.18.0; independent frozen dependency install and workspace
build. Stack detection selected the root JavaScript profile; engineering standards
and JavaScript/TypeScript packs were read for the actual TypeScript code.

The preserved baseline used real authority journals, `runHook`, local Unix IPC,
daemon authorization and hub SQLite handlers. SessionStart registered A; activity
at B produced `failed`, `registration-rejected`, `ipc-hello`, zero inbox calls and
zero output, leaving the message unread. The recorded-context Claude client still
bound the same owner. The corrected baseline had one expected failure and two
passing controls. A first command matched no package because the CLI is named
`kommutator`; the actual baseline used `pnpm --dir packages/cli exec vitest run`.
The first test draft also expected wrong-conversation detail fields that its early
return does not emit; that expectation was corrected before the final baseline.

After implementation:

- `pnpm -r build`: passed.
- `pnpm --dir packages/cli typecheck`: passed.
- `pnpm --dir packages/cli exec vitest run test/claude-hook-activity-cwd.test.ts
  test/hooks.test.ts test/claude-authority-diagnostics.test.ts
  test/hook-retirement-outcome.test.ts`: 34 tests passed in 4 files.

The new fixture has 14 cases: matching/different/absent activity cwd, UserPromptSubmit
and Stop, fresh policy plus explicit-project rejection, actual conflict inspection
at B in an isolated home, conflicting SessionStart, captured SessionEnd with and
without a newer generation, ended authority, manual/Codex exclusion, wrong
conversation and stale generation. Successful activity preserves session, project,
owner count and journal generation; only shown headers are acknowledged. Existing
authority tests additionally exercise birth changes and generation/retirement races.

Initial candidate checks exposed incorrect fixture assumptions, not runtime fixes:
conflicting SessionStart fails earlier during journal publication; ended authority
throws an ordinary Error and maps to the existing `unexpected` reason; prepared
SessionEnd reports `retired-locally` when its tombstone is observed. Instrumented
ground truth showed compatibility preflight reconciled and flushed one session.gone
before the rejected hello, with an empty outbox and actual remote state `gone`.
The final test separately checks that observed hub state rather than inferring
remote retirement from the local marker or hook observation. The newer-generation
control verifies that the current owner stays active.

Private logs remain under
`~/.local/state/kommutator-investigations/nov29-transaction-errors/`:
`hook-cwd-build.log`, `hook-cwd-baseline-actual.log`,
`hook-cwd-baseline-corrected.log`, `hook-cwd-candidate-build.log`,
`hook-cwd-candidate-tests.log`, `hook-cwd-candidate-tests-corrected.log`,
`hook-cwd-retirement-observed.log`, `hook-cwd-candidate-final-focused.log`,
and final `hook-cwd-candidate-qualified-focused.log`. Earlier failed test drafts are
retained as evidence, not counted as additional product defects.

## Limits

The fixture calls `runHook` to completion, not the hard-deadline process entrypoint,
and exercises the Claude client wrapper rather than an actual vendor MCP launch.
Most cases stub conflict inspection to avoid external settings; the dedicated
conflict case executes the real inspector with isolated home/config directories.
No installed hooks, production services, vendor settings or live journals changed.

This controlled mechanism does not establish the cause of historical report 550.
Full ordered workspace gates, implementation review, independent QA, packaging and
live qualification remain with the coordinator. No version bump, commit or
publication was performed by the implementer.

## Additional remote observations

Messages 553 and 555 from the remote knowledge-engineer report differing shell
and registered cwd with repeated registration-rejected hook observations. After
returning to registered cwd, two observations were attempted-only. This supports
correlation with the controlled scenario, but attempted-only does not prove
successful execution or delivery, and shell cwd is not direct saved payload
evidence. No live hook was replayed or authority record edited.
