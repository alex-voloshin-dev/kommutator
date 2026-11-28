---
type: release
feature: feedback-nov28
status: draft
version: 0.19.0
changelog:
  - "Added audited local preview and disposition for reconciled RPC-blocked sends and board writes."
  - "Fixed silent name resolution by presenting requested and resolved names in MCP set_status."
  - "Changed Claude authority errors to retain static failure categories and recovery guidance."
  - "Added bounded test IPC phase evidence before cleanup without changing runtime timeouts."
breaking:
  - "Local state migrates from schema5 to6; older daemons reject it. Do not downgrade or restore stale state after new operations."
---
# Kommutator 0.19.0 candidate

Not published or deployed yet. The release helper proposes a minor semver bump
for the new local operator feature. Runtime contract4 and hub schema8 remain.

## User-visible behavior

Explicit MCP name updates report the actual resolved handle. A repeated requested
name preserves its previous allocation; a suffix is not proof of a current collision.
Hook wake delivery requires a supported hook opportunity, not an idle-window interrupt.
New identities should start with unread-only inbox instead of a predecessor cursor.

Claude authority errors distinguish missing, ended, malformed, mismatched, changed,
unreadable or unavailable-birth evidence. Existing authority fences and recovery
instructions remain. The change does not manufacture a missing SessionStart or
claim the historical remote load-related registration failures are solved.

Local CLI outbox inspect/dispose is explicit, preview/revision based, audited and
idempotent across restart. It preserves rows/replay keys and uncertain remote results;
operation_status retains its strict blocked response. It never resends or confirms
delivery. No production disposition is authorized or performed by this release.

## Qualification and retained failures

Component correctness/security/external reviews approve. Independent QA added real
CLI/socket disposition, migration/replay, active-health/updater and authority lifecycle
cases. The first integrated names/authority gate passed930 tests and failed one
existing operation-timeout case before its method was recorded. Isolated later passes
do not explain it. Test-only bounded phase evidence was added; 100/500ms IPC budgets
and retries/assertions are unchanged. Hook140/90ms budgets remain, full-process limit
strictly300ms and target200ms.

The QA command using literal -- unexpectedly ran complete CLI suites rather than
selected files; actual outcomes are preserved in component reports. The disposition
QA outer shell was intentionally terminated after its CLI suite completed to prevent
an unintended second full suite. Its corrected focused checks passed. One new updater
assertion initially omitted an existing warning; the assertion now requires it.

Final integrated ordered build/typecheck and960 workspace tests passed on the
0.19.0 candidate. Integrated correctness/API/security and external reviews approve;
two minor documentation qualifications were corrected. Full local release gate passed960 workspace and163 script tests, audit, integrity,
clean-PATH and synthetic exported E2E. Exact-source hosted branch46181449632 and
PR46181453245 passed first attempt, as did both secret scans. Source scan had no
findings; raw artifact scan exit1 had two verified path-key license SHA-256 false
positives. An initial assessment helper used the wrong payload-relative path and
failed without establishing anything; corrected byte checks matched. Public downloads,
clean vendor installations and local rollout have not yet been performed.

## Not validated

No claim of real model dialogs, native idle wake, physical subnet denial, unattended
Windows reboot or day-long message delivery. Issue9/19/22/25 historical causes remain
open. The bounded I/O follow-up had no failed probe and cannot attribute old stalls.
