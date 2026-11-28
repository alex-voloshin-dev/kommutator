# November 28 name-resolution and delivery guidance

## Assumptions and scope

The direct maintainer request is the implementation plan. The field reports request either
exact-name refusal or an explicit indication that a requested name was substituted. This
change implements the additive indication, not a new rename protocol. No PRD or plan existed.
Agentic Forge stack detection selected the JavaScript root manifest; the actual modified
sources are TypeScript, so both stack packs and the repository's declared gates were read.

## Investigation

The hub's `availableName` reserves handles for `ended_at IS NULL`, irrespective of project.
`updateSession` intentionally retains `requested_name` separately. Its replay test in
`packages/hub/test/session-board.test.ts` requires the same resolved suffix after the former
holder ends. Reevaluating that old request would break the existing replay contract.
The field inference that any displayed `gone` row necessarily releases its handle is not
valid: terminal end and displayed state are separate fields. No other session's private
identity or termination details are exposed by this change.

The confirmed presentation problem is that MCP `set_status` previously returned only the
session/replayed result; it did not explicitly flag requested-name versus resolved-name
mismatch. Three new SDK-facing regressions fail on that original implementation.

## Implementation

- Add presentation-only `name_resolution` for a valid completed update when an explicit name
  was requested: normalized requested name, resolved name/handle and exact-match flag.
- On mismatch, static guidance explains retained resolution and avoids inferring a current
  collision. Existing session/replayed evidence is unchanged.
- Queued results and status-only updates are unchanged; no lookup, retry or additional write.
- Clarify MCP/skills hook-only wake and identity-scoped inbox cursor semantics. Threaded reply
  guidance preserves predecessor identity/privacy and forbids blind resend after uncertainty.
- No hub/protocol wire schema, daemon schema, runtime contract, timer or ownership change.

DESIGN section 19 records the contract; PROTOCOL documents the MCP-only projection.

## Checks performed

Pinned Node 26.13.0 / pnpm 12.18.0, isolated frozen dependency installation.

- Baseline build passed.
- Baseline new projection tests: **3 failed / 9 passed**; all three failures are absent
  name-resolution fields. `/tmp/kom-nov28-names-baseline.log`.
- Candidate ordered `pnpm -r build` and `pnpm -r typecheck`: passed.
- Candidate focused MCP suites: **42 passed**, two files.
  `/tmp/kom-nov28-names-focused.log`.
- Additional malformed-result and role-only negative cases: **46 passed**, two files.
  `/tmp/kom-nov28-names-focused-round2.log`.
- `git diff --check`: passed.

Full workspace and packaging gates have not been run by this implementation role; root
requested review first. Independent review/QA and release qualification remain pending.
The historical name routing reports and registration/storage failures are not declared fixed.

## First integrated gate

After integration with authority diagnostics, ordered build/typecheck passed.
Workspace tests: protocol41, hub209, agentd305, CLI375 passed/1 failed
(total930 passed/1 failed). Existing operation-timeout.test.ts first case threw
an IPC timeout at ipc-client.ts229; the output did not identify failing method.
No timeout budget was increased. Fifteen hook timing samples were below200ms.
The log is retained privately as phase1-test.log; a separate test diagnostics
change is being prepared. A later passing repeat cannot establish this cause.
