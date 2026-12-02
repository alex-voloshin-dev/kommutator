---
type: tech-design
feature: outbox-disposition
status: draft
review_decision: proceed
date: 2026-11-28
requirements_source: explicit-user-request-no-prd
decisions:
  - adr-001-local-disposition.md
components:
  - packages/agentd/src/registry.ts
  - packages/agentd/src/core.ts
  - packages/agentd/src/operations.ts
  - packages/protocol/src/schemas.ts
  - packages/protocol/src/results.ts
  - packages/cli/src/commands.ts
risks:
  - "An operator may reconcile the work incorrectly; disposition cannot establish remote non-commit."
  - "CLI is a local-user boundary, not isolation from another process of that user."
  - "Retaining audit consumes disk and observation capacity; fail closed at the disposition cap."
  - "An earlier hub request can commit after a local timeout; disposition does not cancel remote effects."
---

# Explicit local disposition of blocked work

Unreleased amendment proposed 2026-12-02, pending review: the
[historical-address design](../malformed-outbox-disposition/tech-design.md) narrows
the malformed-parameter exclusion below by using historical `Message` only for
retained-send destination syntax. All other validation and recovery gates remain.
The original text below describes the released eligibility rule; the amendment
does not authorize applying dispositions to any real rows.

There is no PRD. The user requested investigation, fixes and a qualified release;
the concrete report is nine retained `message.send`/`board.put` rows after the
remote team independently reconciled the corresponding work. This design assumes
an operator wants to stop attempting those exact rows and preserve uncertainty,
not to certify delivery, change recipient identity or silently clear all errors.
Peer reconciliation is evidence to inspect, not authorization to modify their host.

## Existing implementation and constraints

- `Registry` schema 5 stores `outbox(id, local_key, method, params, created_at,
  error)`. Parameters retain replay keys. `outbox()` currently returns every row;
  `outboxEntry()` is used both by flush and operation observation.
- `flushQueue()` serializes flushes, skips error rows, and blocks a local owner's
  later work for failed lifecycle entries or replay-horizon errors. It awaits
  transport before transactionally recording confirmation/removing the row.
- `blockOperation()` records the outbox error and optional mutation observation
  in one transaction. Some legacy sends and all `board.put` rows have no tracked
  observation. `Operations.status()` requires the exact current owner and linked
  retained outbox row; its outcome is queued, blocked or confirmed.
- CLI management uses `ipc.hello(client=cli)` and `requireCli()`. The socket is
  mode 0600 in a 0700 directory. This provides the existing local OS-user boundary,
  not a cryptographically authenticated human: a same-user process can speak CLI.
- Rejection is the last attempt's evidence, not proof of non-commit. A previous
  reply may have been lost. Hub replay keys, board CAS and receipt semantics
  must not change. Do not restore an old state database or downgrade after use.

## Scope and operator interface

Add local management only, with lazy daemon start disabled:

1. `kom outbox inspect --id <positive-safe-integer>` calls
   `outbox.inspect({id})`, returning a bounded metadata preview and revision.
2. `kom outbox dispose --id <id> --revision <64-hex> --request-id <uuid>
   --reason work-reconciled --reference <bounded-reference>` calls
   `outbox.dispose`. The CLI requires all flags and prints the exact result;
   there is no bulk/default selection or automatic yes path.
3. Re-run `inspect` after a lost response. Repeating the exact apply request
   with the same request ID returns its retained disposition, without another
   action. A new ID cannot supersede an existing disposition.

For a previously committed request, compare its complete stored apply arguments
(row ID, original revision, request ID, reason and reference) before checking a
new daemon-start revision. An exact repeat remains a read of the committed result
after restart. Reusing that request ID with any different argument is a conflict.
Only a request with no retained matching commit proceeds to current-revision
validation. A disconnected reply never authorizes generating a fresh request ID
and guessing that the prior action failed.

No MCP tool, remote hub method, environment auto-action or background cleanup is
added. Hook/shim/generic peers are rejected before lookup. Do not claim that this
prevents a same-UID agent from intentionally running the management CLI. Product
instructions require explicit local operator authorization; the feature does not
create a new OS security principal or infer permission from peer messages.
Implementation/release permission does not authorize applying dispositions to
live rows. Stopping a delivery intent is an explicit operator action even though
audit is retained. Release qualification uses isolated disposable queues only;
deployment never auto-applies to local row 644 or the nine reported remote rows.

Only currently blocked `message.send` and `board.put` with an existing `RPC <code>:`
error are eligible in phase one. Parse the fixed local prefix and integer code;
do not trust or reflect arbitrary suffix text. Parse stored parameters with the
appropriate existing schema shape and require the original replay UUID. Missing
session rows, malformed parameters, lifecycle/receipt/topic methods, no error,
replay-horizon and missing-session failures are ineligible. A tracked observation,
if present, must match outbox ID/method and its historical owner tuple's local
key, and be `blocked` with category `hub-rpc`; contradictions fail closed. Decode
the retained owner tuple using its existing format rather than inferring authority
from a display handle. Do not require that historical owner tuple or session UUID
to equal the current session record: legitimate retirement, replacement or later
lifecycle epochs must not prevent an explicitly authorized operator from inspecting
old work. This exception is confined to operator linkage validation; normal
`operation_status` ownership fences remain unchanged. An absent observation is supported for
legacy sends and board writes and explicitly shown as untracked.

The preview includes row ID, method, creation time, exact stored local owner key,
stored/current hub session IDs where known, operation UUID if retained, typed
last rejection code/reason, replay-key digest, payload digest, eligibility,
disposition and revision. No message/board bodies, endpoint/token, raw params,
raw remote errors or private owner records are returned. A digest is not proof
that the operator reviewed the payload: references/receipts must be reconciled
outside this metadata view. `reference` is 1–256 printable ASCII characters,
no controls, persisted as operator-supplied text, never rendered as instructions.
Reason is a fixed enum (`work-reconciled` initially); it is an assertion, not a
verified remote outcome. The operator can inspect retained old work without
reviving or impersonating its former session.

## Exact revision and concurrency

Revision is SHA-256 of a domain-separated canonical array containing a random
daemon-start nonce, every original outbox field, the complete linked observation
or absence, current local owner record or absence, and disposition absence.
Hash private fields without returning them. Use raw stored strings with fixed
array ordering, not lossy parsed subsets. A daemon restart invalidates outstanding
previews. Include all mutations that can affect ownership or outcome; don't let
a renamed/rebound local key silently reuse an earlier operator preview.

Apply validates strict bounds, CLI origin, eligible row, request ID uniqueness,
revision and absence of in-flight work again **inside a synchronous registry
transaction with no await**. Use constant-time digest comparison where practical.
Track the exact outbox IDs in flight from immediately before transport dispatch
through its confirmation/rejection processing in a `finally`-cleared set.
Reject an apply if that row is in flight or has a live submit waiter. Do not wait
for unrelated flush completion; an unrelated stalled request cannot prevent
inspection of an already-blocked row. The transaction is the linearization point.

`flushQueue()` must re-read active eligibility immediately before dispatch and
re-check disposition before applying any result/error. Snapshot entries are not
authority. An already disposed row must never be dispatched, confirmed, removed
or re-blocked by a stale local callback. The in-flight exclusion makes this rare,
but the post-await check is required defense and a tested contract. A late remote
commit from a previously timed-out attempt remains possible and is not undone.

## Durable representation

Advance daemon schema to 6 and add `outbox_dispositions` keyed by outbox ID, with
unique `request_id`, original revision, disposition time, fixed reason, reference
and bounded actor metadata (`local-cli`; process ID if independently available,
never a claimed session identity). Store an immutable serialized snapshot of the
complete linked observation, or explicit null when absent, in this audit record
at the same transaction boundary. It records the historical owner and outcome
reviewed by the operator, independently of future authorized observation refresh.
Keep the original outbox row intact: params,
replay key, error, timestamps and local key are not rewritten or deleted.
Disposition itself leaves the linked observation unchanged. Existing legitimate
`Operations.refresh`/`attach` may still update its current owner/session binding
under the already-reviewed continuity contract; they do not rewrite the audit
snapshot or change the recorded transport outcome. Audit insertion and
exclusion from active work are atomic because exclusion is the presence of this
same table row, not a separately updated flag.

Separate registry accessors explicitly: active work queries exclude disposition
joins; retained-row queries include them for inspect/audit/operation observation.
Do not globally change `outboxEntry()` without auditing each caller. Every dispatch,
lifecycle ordering, status and submission path must use the intended accessor.
No archive pruning, restore-to-active or resend endpoint exists in phase one.
The original IDs/replay keys remain unavailable for a second automatic admission.
Existing operation UUID collision checks remain intact.

Limit retained dispositions to 1,024 and the cumulative UTF-8 bytes of their linked
original rows plus immutable observation snapshots and audit metadata to 64 MiB.
Use an explicit deterministic encoding of all row fields for accounting; store
the charged byte count with each disposition so future observation owner refresh
does not change or evade the historical charge. The separate mutable observation
store retains its existing capacity accounting. Count in
the apply transaction; exceeding either bound rejects the action without changing
the active row. Do not delete old audits to make room. Existing observation
retention/capacity remains unchanged: disposition does not manufacture confirmation
or free a blocked observation slot. This is a deliberate phase-one limit, stated
in output/docs; a later retention/replay-horizon design is separate work.

Crash before commit leaves a blocked active row. Crash after commit retains the
disposition; restart skips it. Missing/old daemon schema cannot treat it as live:
existing older runtimes reject unknown schema 6. Create a `VACUUM INTO` backup
before migration under the normal updater. No automatic rollback/restore.
No hub migration is required (hub schema 8 unchanged). Runtime contract 4 and
wire protocol version need not change because only new operator methods and
permissive status metadata are additive; existing strict operation result shapes
remain exactly unchanged. Old daemons fail the new operator command as unsupported;
never fall back to SQL.

## Outcome, health and compatibility

Operational disposition is separate from transport outcome. Exact-owner
`operation_status` still returns the exact existing `outcome: blocked` shape with
the prior rejection: **no disposition field or new outcome is added in phase one**.
`OperationBlocked` and `OperationStatus` in `packages/protocol/src/operations.ts`
are strict, and the old MCP uses these strict schemas; an optional extra field
would break compatible clients rather than be ignored. It does not return
confirmed, cancelled-at-hub, delivered or safe-to-resend. Preserve authorization
and unknown behavior for foreign/expired observations; an operator-only audit
does not grant a successor owner lookup access. Keep the retained outbox accessor
for this path so disposition does not silently turn the result into unknown.

Status active outbox depth/blocked counts exclude disposed rows and expose
`disposed_count` separately. Aggregate health may recover when no active issues
remain, while a fixed warning states that dispositions preserve unresolved remote
outcomes. Do not erase last_error/history. Operator inspect provides durable
individual audit, without enumerating every payload in status. The local release
updater's queue snapshot/gate must accept the additive count and distinguish active
work from disposed evidence; do not misclassify operator disposition as delivery.
Operator audit is available through `outbox.inspect`, not through the operation
wire result. Current status projections are object-based and retain additional
top-level metadata (`compactStatus` spreads the remaining fields); additive
`disposed_count` belongs at that level, not inside a strict operation record.
Test old status projection/compatibility probing against the new status shape.
Old clients continue to parse the unchanged blocked record conservatively.

## Requirements and qualification

| Requirement | Component / proof |
| --- | --- |
| Stop only the reviewed row | Strict CLI selection, full revision, stale-preview test |
| Preserve audit and uncertainty | In-place retained row + unique disposition; operation stays blocked |
| No accidental replay | Active-query exclusion, in-flight guard, restart/late callback tests |
| Legacy board/send support | Observation absent allowed; malformed or contradictory state denied |
| No identity takeover | CLI operator metadata only; current-owner observation fences unchanged |
| Bounded operation | One-row methods, strict fields, row/byte caps, no full payload output |
| Visible health improvement | Active vs disposed counts tested in status and updater |

Before release prove baseline lacks supported disposition, then test successful
tracked/untracked sends and board CAS failures; lifecycle/receipt/missing-session/
horizon/queued/confirmed refusal; shim/hook denial; malformed/injected fields;
revision invalidation for every row/observation/owner mutation and restart;
duplicate request ID exact-repeat versus conflicting reuse; concurrent apply;
active and delayed transport responses; crash transaction boundaries and restart;
foreign-owner operation lookup; an old blocked observation after its owner's
lifecycle epoch changes; authorized refresh/attach after disposition preserving
the immutable audit snapshot and its byte charge; count/byte limits; no change to hub replay keys,
receipts or board state. Use isolated databases only. Independent security review
must verify authority claims and output redaction. Full ordered build/typecheck/
tests plus packaging and public install/deploy gates remain required.
Include a mixed-version regression using the released 0.18.0 strict
`OperationBlocked`/`OperationStatus` schemas and MCP projection: the disposed
operation must parse as blocked, never fall back to unknown or an invalid result.
Retained-row lookup, rather than active-only lookup, is required to pass this test.

## Open limitations

This design does not decide whether any of the nine remote rows should be stopped,
does not operate on that remote machine, and does not repair storage stalls or
missing hook registration. A reconciled work assignment is not proof that its
original transport mutation failed or will never commit. Phase-one disposition
is irreversible local suppression with retained audit; correcting an erroneous
operator choice requires a separately reviewed contract, not a hidden retry flag.
