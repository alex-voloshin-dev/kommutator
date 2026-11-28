---
type: qa
feature: outbox-disposition
status: focused-pass
date: 2026-11-28
---

# Independent QA

QA read the Agentic Forge 2026.11.21 develop/qa-engineer workflow, detected the
stack and read engineering standards and JavaScript/TypeScript packs. Work was
confined to this dedicated worktree. No live daemon, hub or queue was changed.

## Added coverage

- A built CLI process connects to an isolated real daemon Unix socket. Two
  tracked sends are rejected by a conformance hub. CLI inspect returns bounded
  metadata without the message body; dispose preserves a reference containing
  spaces; exact repeat returns the same audit with replayed=true; inspect sees
  retained disposition; conflicting reuse rejects. No hub calls are made by
  disposition or a subsequent flush, and the original row remains unchanged.
- The other blocked row remains active and aggregate health stays degraded.
  Compact MCP status/health projections retain the disposition warning/count,
  report only the active backlog and preserve the blocked operation result.
- Updater readiness accepts unchanged old active failure alongside disposed
  audit metadata, rejects changed/new active failures, false healthy claims and
  disconnection, and accepts no active work without discarding disposition
  metadata. Input snapshots are unchanged and the existing safety warning is
  asserted exactly.

Existing adversarial cases were reviewed and executed: full row/observation/
owner CAS, restart nonce versus exact replay, historical-owner operation fences,
malformed and contradictory records, RPC-only method eligibility, audit caps,
in-flight exclusion, obsolete success/rejection callbacks, actual socket
classification and migration rollback/handle release.

## Results

Ordered workspace build and typecheck passed under Node 26.13.0 / pnpm 12.18.0.
The CLI invocation unintentionally forwarded a literal `--` to Vitest, running
its full package suite: **363/363 passed**, including both CLI outbox cases.
The outer orchestration shell was paused while the CLI child continued, then
terminated only after the CLI suite completed successfully. This prevented its
queued unintended full agentd run. The terminated orchestration is not a green
end-to-end command; the completed CLI outcome is independently retained in its log.
The corrected explicit focused agentd run passed **26/26**. Updater script tests
passed **27/27**. `git diff --check` passed.

The first updater run failed one new assertion because QA omitted the existing
readiness safety warning from the expected object. The assertion was corrected
to require that exact warning; no production code or safety behavior changed.
The original failing log is retained alongside the successful run.

At isolated component QA commit e9ed492, `git diff v0.18.0` is empty for protocol
`operations.ts` and CLI `mcp-projections.ts`. Integration adds name-resolution
presentation to the latter, but its compactStatus/statusHealthDetails functions
and the strict operation schemas remain unchanged. The tested functions
are byte-identical to released 0.18.0. This verifies schema/projection compatibility,
not a running old vendor client across a real deployment.

Private logs: `/tmp/kom-disposition-qa-build.log`,
`/tmp/kom-disposition-qa-typecheck.log`, `/tmp/kom-disposition-qa-cli.log`,
`/tmp/kom-disposition-qa-agentd.log`, `/tmp/kom-disposition-qa-updater.log`
(first failed assertion), `/tmp/kom-disposition-qa-updater2.log`.

## Remaining gates

No production defect was exposed by this QA. The full integrated workspace gate,
release packaging, final-head CI, public installs and actual rollout remain
parent-owned. No live row disposition, real remote delivery/cancellation,
physical subnet or native idle wake is demonstrated by these tests.
