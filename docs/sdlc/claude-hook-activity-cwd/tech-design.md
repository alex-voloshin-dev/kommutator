---
type: tech-design
feature: claude-hook-activity-cwd
status: approved
date: 2026-11-29
review_decision: proceed
decisions:
  - Project verified SessionStart cwd into non-SessionStart Claude plugin hellos only.
  - Preserve all current hello fields except cwd and the existing generation projection.
  - Keep daemon identity and project fences and payload-scoped conflict inspection unchanged.
components:
  - CLI runHook authority-to-hello projection
  - Existing activeClaudeRegistration and prepared SessionEnd authority
  - Existing daemon binding and behavioral regression fixtures
risks:
  - Whole-record replacement would reuse stale identity or suppress explicit project conflicts.
  - Authority can change during asynchronous work; existing generation and daemon fences remain necessary.
  - Activity-directory integration conflicts can still suppress hook output by design.
---

# Claude plugin activity hooks retain registered cwd

## Inputs and scope

No PRD exists. Assumed goal from the requested investigation: allow an already verified
Claude plugin owner registered at cwd A to receive activity-hook headers when an activity
payload names cwd B, without changing the owner, project or conversation. This design
passed independent skeptical/security review, separate from the 0.19.1 packaging work.

The engineer reports a controlled fixture in
`packages/cli/test/claude-hook-activity-cwd.test.ts`: legitimate SessionStart at A followed
by PostToolUse at B rejects, while MCP using the saved A still binds; wrong-conversation
and stale-generation controls pass. This architect read the fixture but did not execute
it. Its result does not prove the original cause of historical report 550.

Read inputs include current ARCHITECTURE/ROADMAP, DESIGN §19 project discovery and Claude
generation/retirement contracts, PROTOCOL caller identity, MVP receipt/fencing constraints,
and knowledge notes `protocol-and-boundaries` and `operability-evidence`. Artifact-home
selected this feature folder and feature-local ADR001 without ambiguity. No schemas,
runtime contract, database, daemon/hub behavior or new filesystem work are required.

## Existing mechanism and selected change

`hook-authority.ts:hookHello` validates a fresh hello with current hook PID/PPID, payload
conversation/cwd, environment project/endpoint/token/policy and payload permission mode.
`hooks.ts:runHook` already resolves verified active authority for plugin Claude, checks
that its vendor conversation equals the payload, and copies only `owner_generation`.
Consequently its IPC hello still contains activity cwd B. The daemon correctly rejects
that changed cwd for the established owner. `mcp.ts` already uses the observed saved cwd.

Within the existing Claude plugin authority branch, retain the fresh hello and project
the verified active `hello.cwd` only when `event !== "SessionStart"`, along with the
existing generation projection. This is a small field projection, not a new authority
resolver or a wholesale replacement of `hello`. `activeClaudeRegistration` already
validates a nonempty absolute cwd, exact owner PPID/birth, current generation and runtime
contract, Claude vendor and retirement state, then rechecks birth/generation/retirement.
The caller's existing exact payload conversation comparison remains before projection.
Do not infer cwd from a parent, Git root, nearby worktree, another owner or environment.

| Event/path | Authority and cwd behavior |
| --- | --- |
| Claude plugin SessionStart | Existing preparation/save validates supplied payload cwd, or existing process-cwd fallback if absent; do not overwrite it from prior authority or soften conflicting-cwd rejection |
| Claude plugin UserPromptSubmit/PostToolUse/Stop | Existing current owner authority plus exact conversation match; use its saved cwd for IPC hello |
| Claude plugin SessionEnd | Use the existing pre-retirement `prepared.retired` record, or existing resolve-then-retire path; project that captured cwd/generation without reading through its own tombstone |
| Manual hooks / explicit Codex hooks | Existing behavior unchanged; no new authority lookup or cwd projection |

Fresh PID/PPID, payload vendor-session ID, vendor classification, explicit project key,
endpoint/token, permission mode and inbound policy remain from the current `hookHello`.
In particular, do not copy saved `project_key` over a newly conflicting `KOM_PROJECT`.
The daemon still rejects explicit caller/daemon project conflicts and checks owner birth,
generation, lifecycle and peer fences. A later generation observed by the daemon wins;
the new projection grants no right to resurrect or retarget an old owner. This change
does not claim stronger protection against a journal update not yet observed by a daemon
than the existing lifecycle implementation provides.

Do not mutate `payload`. Existing `pluginConflicts(profile, payload.cwd)` continues to
inspect activity-context integration settings, and `handleHook` still validates payload
and uses event/Stop state normally. This consciously retains conservative conflict
suppression at B even though the IPC owner stays at A. It avoids silently changing the
conflict-detection trust boundary or adding another settings scan within the hook budget.
MCP continues its existing saved-cwd conflict inspection. Missing/invalid authority must
fail open with no headers, never fallback to the payload cwd or publish SessionStart.

## Requirements, risks and verification

| Requirement / risk | Mechanism and required evidence |
| --- | --- |
| Legitimate activity at B should retain owner A | Real daemon/conformance fixture checks hello cwd A, unchanged hub session/project and one owner, shown headers then receipts |
| No whole-record replay or stale policy | Assert current hook PID/PPID and current endpoint/token/permission/policy are preserved; no saved identity-field spread |
| Explicit project remains enforceable | Change `KOM_PROJECT` after SessionStart; activity at B must reject before polling and leave deliveries unread |
| No conversation/owner substitution | Existing reader and daemon checks; negative wrong-conversation, ended authority, wrong birth/owner and stale-generation fixtures |
| SessionStart retains its own boundary | Same-owner conflicting-cwd SessionStart still fails; it must not be normalized to old cwd to bypass validation |
| Retirement race remains fenced | SessionEnd with activity B uses captured A; a concurrent newer generation must not be retired by the older generation |
| No scope expansion | Manual/Codex regression controls; payload-scoped plugin conflict still suppresses output at B |
| No receipt/timing regression | Existing hook tests retain shown-only acknowledgements, DND/Stop behavior, fail-open stdout and unchanged 140/90-ms timers |

Implementation should extend the existing behavioral fixture rather than add tests of
documentation text. Cover matching cwd, differing cwd and absent activity cwd (saved
authority wins after ordinary payload/hello validation). Verify the actual hello arguments
and that no new registration, project migration, generation or hub identity is created by
activity. Assert explicit-project rejection happens before inbox polling/output/receipt,
and exercise the real conflict-inspection boundary separately because the baseline fixture
mocks `pluginConflicts`. Preserve the untracked baseline fixture supplied by the engineer.

SessionEnd coverage must distinguish local retirement from successful daemon processing;
neither output absence nor a local marker proves remote retirement. Preserve original
error observations and no automatic retry/replay. No production vendor settings, hooks,
services or journal state are changed by this design.

Following independent skeptical/security review, implementation qualification must run the
repository's ordered build/typecheck/test gates and packaging checks where applicable.
A deterministic fixture establishes this mechanism, not historical incident attribution
or live acceptance. This architect ran no runtime tests; release/live qualification,
report 550 attribution and existing platform/day-long gates remain separate.

## Design review evidence

The coordinator reported final approval without findings from independent agents
`/root/phase_design_skeptic` and `/root/transaction_security`. Their reported checks
covered verified cwd-only projection, preserved fresh identity/policy/project assertions,
captured SessionEnd authority, activity-cwd conflict inspection, manual/Codex exclusion,
and the explicit limit on journal races not yet observed by the daemon. These internal
results are coordinator-reported; no separate reviewer artifact was supplied.

The implementer directly read the external review at
`~/.local/state/kommutator-release-prep/nov29-transaction-errors/hook-cwd-design-external.log`:
`verdict: approve` and `(no findings)`. These are design approvals, not implementation,
release or live-vendor qualification.
