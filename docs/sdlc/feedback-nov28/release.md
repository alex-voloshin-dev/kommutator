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
# Kommutator 0.19.0 release

Published November28 at19:37:36UTC, PR40 merged at19:38:14UTC. Immutable tag
commit306e705c1369abd39c9bf62df81f0987e8e4c1e4. Runtime contract4 and hub schema8 remain.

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
failed without establishing anything; corrected byte checks matched. Public anonymous downloads matched SHA-256; real clean Claude/Codex installations
launched MCP0.19.0, private setup200 and foreign Origin403. Final-head branch
46181686462, PR46181692212 and tag46181908489 passed first attempt.

## Not validated

No claim of real model dialogs, native idle wake, physical subnet denial, unattended
Windows reboot or day-long message delivery. Issue9/19/22/25 historical causes remain
open. The bounded I/O follow-up had no failed probe and cannot attribute old stalls.

## Completed local rollout

The announced window began no earlier than20:00UTC. Ordinary pinned updater exited0
without manual reconciliation. Hub started20:01:33.167975592UTC; daemon20:01:39UTC.
Hub, daemon and actually reloaded Codex MCP report0.19.0, contract4, connected and
caller active. Both plugin files updated; live Claude MCP was not verified. Five
Codex hooks report trusted/enabled without manual trust writes; this is not proof
of each new hook executing.

Current daemon/hub schemas6/8 and VACUUM INTO backups5/8 passed quick_check.
Required hub indexes exist. Checkpoint idle/appliedVersion0.19.0; timer restored active.
Rows644/936/941 remain byte-hash equivalent in relevant parameters/errors; no
disposition was applied, audit table empty. Aggregate remains degraded by those
three old blocked rows. A read-only inspect644 preview succeeded.

Bounded rollout observation:30 probes,29 expected401 and one800ms timeout on the
old0.18.0 process at20:01:14UTC with matching journal wait. All19 probes attributed
to0.19.0 returned401. This is neither a universal cause nor long-term stability
proof. See rollout evidence and completed pre-cutover/counter-attempt evidence.
