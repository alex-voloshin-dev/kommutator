# ADR 001: Retain blocked work and stop its local scheduling explicitly

## Context

The existing queue retains rejected mutations because a last rejection cannot
exclude an earlier committed attempt. Operators now have independently reconciled
work but no supported way to stop exact retained rows without direct database
editing. Sessions can have ended; legacy sends and board writes may have no
tracked observation. The same OS user already controls the daemon and private DB.

## Decision

Expose preview and exact-CAS disposition only through the existing private CLI
management boundary. Keep each original outbox row and replay key; atomically
insert a bounded immutable disposition record that removes it from active
scheduling. Preserve transport outcome and owner checks separately. Reject any
in-flight, lifecycle, receipt or non-RPC-blocked row. Provide exact request-ID
idempotence and operator audit without remote side effects or MCP exposure.
The audit captures an immutable observation snapshot and its byte charge;
authorized continuity refresh of the separate live observation remains allowed.
Operator eligibility checks historical linkage to the outbox, not equality with
a later owner's lifecycle epoch; this grants no successor session lookup access.
The existing strict operation result shape is unchanged. Disposition audit is
shown by operator inspect and separate permissive status metadata only.

## Alternatives considered

- **Delete the row after a reconciliation note.** Simple and frees capacity, but
  destroys original replay evidence and makes crash/late-result handling harder.
  Rejected for this first contract.
- **Move the full row to an archive transactionally.** Viable with disciplined
  migrations and lookups; rejected here because in-place retention preserves
  existing observation links and limits duplication. Explicit active/retained
  accessors are still mandatory.
- **Keep all rows blocked forever.** Safest absence of new authority, but cannot
  meet the request for audited operational resolution and leaves health permanently
  degraded. Retained disposition addresses visibility without declaring delivery.
- **MCP owner-only cancellation.** Convenient for live owners but fails old owners
  and untracked board rows, and invites peer-prompt-driven loss of pending work.
  Defer until there is a separate authority and interaction design.
- **Offline-only database tool.** Eliminates local in-flight races but imposes a
  daemon outage on every decision and needs a new exclusive offline lock protocol.
  Prefer the daemon's existing single writer with explicit in-flight exclusion.
- **Automatically retry after fixing membership/recipient/CAS.** Can execute work
  that was already handled or target a successor. Rejected: no new replay key or
  automatic resubmission is authorized by reconciliation.
- **Add optional disposition to operation_status.** Rejected: released operation
  schemas are strict, so even an optional new field breaks older clients.
- **Negotiate richer operation results or bump runtime contract.** Sound options
  for future session-level disposition visibility, but they require a coordinated
  compatibility transition. Defer that scope; exact old results plus local audit
  meet the phase-one operator requirement without breaking working clients.

## Consequences

Schema 6 prevents older daemons from replaying records they cannot interpret.
No hub change is needed. Audits consume bounded retained storage and stopped
observations still consume the existing observation capacity; no pruning is
introduced. CLI is not protection against a malicious same-UID process, and
documentation must not claim human authentication. Remote effects remain
uncertain, including commits after a prior local timeout. An operator mistake
is retained and visible rather than silently undone.
