# N03 design review — round 1

Verdict: changes. The initial draft remains unapproved; no implementation was written.
The amendment schema validates. Running `review-decision --verdict changes --iteration 1
--gate-green yes` returned `revise` after applying the proposed corrections.

## Independent reviewer (parent orchestrator)

- **Major:** `openVerified` / `initializeDescriptor` cannot represent post-publication
  uncertainty with attempted revision. Define explicit results, lease release and explicit
  reconciliation; rereading must not become proof of durable initialization.
- **Minor:** fresh-directory emptiness check must occur in the same writer critical section
  as descriptor publication, or native descriptorless mutation must be prohibited.
- **Minor:** Windows ancestor rights must distinguish harmless sibling creation from
  DELETE, DELETE_CHILD, WRITE_DAC and WRITE_OWNER affecting the selected chain. Keep the
  final private DACL strict. Deferring legacy migration to N06 is acceptable if explicit.

## External reviewer

The parent ran the external lens against the unchanged initial draft. Its retained log is
`~/.local/state/kommutator-maintenance/dec04-native-clients/native-profiles-design-external.log`.
The engineer read that log after the run completed. Original findings:

- **Major:** fresh initialization can encounter bootstrap contention or uncertain descriptor
  publication, but `openVerified` returns only VerifiedProfile. The fixed-code exception
  contract cannot represent uncertainty with attemptedRevision. Define explicit initialization
  results and reconciliation without automatic retry.
- **Major:** `linkat` temporarily exposes a two-link target; replacing a file leaves an open
  old generation with zero links. Mandatory single-link validation rejects normal concurrent
  readers. Crash between link and temp unlink makes the target persistently unreadable,
  contradicting harmless retained temps. Define coordination or narrowly justified validation,
  crash refusal/recovery, and deterministic publication/old-reader pause tests.
- **Minor:** an embedded per-record counter can increment in the same envelope under the
  existing writer lease. Remove the false extra-transaction argument; compare overflow and
  token reuse after recreation/restoration accurately.

## Revision prepared for round 2

The revision adds explicit initialized/opened/busy/conflict/uncertain results, explicit
observation-only initialization inspection, and native lock ownership/release rules.
Fresh emptiness and create-if-absent run in one writer section; generic mutation requires a
valid descriptor. Windows ancestor permissions distinguish sibling creation from chain
replacement. Readers now take the writer lease and can return busy; exclusive native rename
replaces `linkat` entirely, retaining strict single-link checks without a two-link window.
ADR 002 now compares embedded counters fairly and records publication/reader alternatives.
Round 2 must independently verify these changes before implementation.
