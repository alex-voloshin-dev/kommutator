---
type: tech-design
feature: malformed-outbox-disposition
status: draft
date: 2026-12-02
review_decision: proceed
requirements_source: explicit-user-request-no-prd
decisions:
  - adr-001-historical-address-validation.md
components:
  - packages/agentd/src/dispositions.ts
  - packages/agentd/test/dispositions.test.ts
  - packages/protocol/src/schemas.ts
  - packages/cli/src/outbox.ts
risks:
  - "Historical address acceptance could spread to new admission; keep the override local and test new-send rejection."
  - "Stopping local attempts can conceal unresolved remote effects; preserve the warning, audit, and explicit exact-row approval."
  - "Future divergence between Message and OutboundMessage could widen the exception; review their difference when either schema changes."
---

# Historical invalid addresses in retained-outbox disposition

## Status, inputs and goals

This independently reviewed contract is implemented and unreleased; implementation
review and qualification passed with preserved failures documented in qa.md. No PRD
exists; the user request and repository contracts supply the goals. The
[research brief](research-brief.md) traces the reported eight remote blocked sends
to a reproducible validation path; their actual stored contents remain unverified.
No implementation, release, or peer report authorizes disposing a production row.

The goal is to let an explicitly authorized local operator stop exact retained
RPC-rejected sends whose only payload validation problem is destination syntax.
Preserve all other validation and the existing recovery guarantees. Exclude
resending, correcting destinations, deleting rows, generic malformed-record
overrides, board changes, automatic cleanup, and new remote/MCP APIs.

Prior decisions are the [original disposition design](../outbox-disposition/tech-design.md),
[its final review](../outbox-disposition/review-design-2.md), the address-admission
decision in [DESIGN §19](../../DESIGN.md#reject-malformed-destinations-before-outbox-insertion-2026-11-11),
and [protocol/identity boundaries](../../knowledge/protocol-and-boundaries.md).
In particular, unknown never means non-commit, historical operator linkage does
not grant successor session authority, and strict operation-status shapes remain unchanged.

## Current failure and proposed boundary

`Dispositions.preview` currently parses retained sends through
`Methods["message.send"]`, which contains `OutboundMessage`. Its `SendAddress`
refinement rejects bare destinations such as `kommutator-feedback` before the
replay UUID and stored session metadata are assigned. The catch consequently
returns `malformed-record`, even when all recovery evidence is intact.

In `packages/agentd/src/dispositions.ts` only, replace that nested `message`
validator with the exported historical `Message` schema when constructing the
existing retained-send schema. Keep the method-derived envelope, its strict
top-level unknown-key rejection, the existing optional bounded `session_id`, and
the required UUID `idempotency_key`. Keep `board.put` parsing unchanged.

Today `OutboundMessage` extends `Message` by replacing only `to` with syntax-checked
addresses. Thus the change removes only address syntax refinement: the recipient
array still has its minimum/maximum cardinality and bounded strings, and message
body, optional IDs, enums, numbers and other fields retain exactly their existing
validation. It does not introduce new nested strictness or remove existing default
behavior. Parsing is solely for eligibility and metadata; never persist parsed,
defaulted, normalized, or stripped output over the raw retained parameters.

No special rejection code is required. The existing fixed `RPC <integer>:` gate
remains; arbitrary suffix text is neither interpreted nor exposed. Address syntax
and the last rejection code do not establish that every attempt failed remotely.
Malformed JSON, envelope/replay corruption, invalid non-address message fields,
owner corruption and contradictory observations continue to fail closed. Existing
`malformed-record` and other result enums remain sufficient.

New `message.send` admission, including tracked, untracked, human CLI, MCP and
offline paths, continues to use `OutboundMessage`; hub validation is unchanged.
Do not change shared `Message`, `OutboundMessage`, `SendAddress` or method schemas.

The small companion CLI change adds help text to `outbox dispose --reason`
identifying its sole accepted value, `work-reconciled`. It changes no parser or
authorization rule. Include it in the implementation plan and verify built CLI
help shows that literal; it does not introduce arbitrary corruption disposal.

## Recovery invariants and compatibility

All prior disposition gates remain: CLI hello and origin checks, supported method,
bounded snapshot, existing parseable owner, RPC-blocked state, coherent historical
observation if present, and exclusion of the exact in-flight row or live waiter.
Absent observations remain supported for legacy rows. Historical identity checks
do not start requiring equality with the current lifecycle/session identity.

The complete raw row, linked observation, owner, existing audit and daemon nonce
still define the revision. Apply rechecks eligibility and revision inside the same
synchronous transaction, with no await. The original row, raw params, replay key
and observation remain unchanged; only the existing bounded immutable audit is
inserted. Existing audit byte charging, active/retained accessors, stale callback
guards and request-ID conflict checks are unchanged. A restart invalidates unused
previews; identical committed requests still replay their retained result.

There is no schema migration, wire version change, new result field, new reason,
or new operation outcome. Session operation status keeps its exact ownership
checks and blocked/unknown behavior. Disposed rows remain retained evidence and
cannot be interpreted as confirmed, delivered, cancelled remotely, or safe to resend.
The operator must approve the exact row/revision and supply the existing request
UUID, fixed reason and reference; implementation approval is not that approval.

## Requirements and validation

| Requirement | Component and evidence |
| --- | --- |
| Historical invalid syntax can be stopped explicitly | Local nested schema override; isolated tracked and untracked bare-address fixtures |
| Other corruption remains excluded | Existing schema/owner/observation gates; negative matrix below |
| New invalid sends remain inadmissible | Unchanged OutboundMessage paths; existing online/offline agent/human and operation tests |
| Exact intent and evidence survive | Existing transaction, raw revision and audit; preservation, no-dispatch and replay assertions |
| No authority or outcome expansion | CLI-only tests and existing strict operation-status/foreign-owner regressions |

First demonstrate baseline refusal using a disposable legacy row with a valid
replay UUID, otherwise-valid message, bare destination and `RPC -32602:` error.
The new positive tests cover both tracked and untracked rows, bare topic and handle
strings, mixed valid/invalid destination arrays, and another RPC rejection code.
For tracked fixtures retain a coherent blocked hub-rpc observation with matching
code; do not create a contradictory observation to obtain the desired fixture.
Assert eligible preview, payload/replay digests, bounded redacted output, explicit
apply, exact raw row and observation preservation, immutable audit, no hub calls
on apply or subsequent flush, active-count exclusion, unchanged strict blocked
status, and exact request replay after restart.

Negative cases include invalid JSON; null/non-object envelope; missing message;
missing, malformed or non-UUID replay key; unknown top-level envelope fields;
invalid stored session type/length; empty/over-limit recipient arrays; non-string
or overlong recipients; missing/non-string/oversized body; invalid message enum or
ID; absent/corrupted owner; contradictory observation; missing/non-RPC failure;
unsupported methods; in-flight work and live waiters. Check that rejected apply
leaves row and audit state unchanged. Preserve existing stale-preview, raw-row/
owner/observation mutation, restart, audit-capacity, authority and board-CAS tests.

Run the required build, typecheck and tests in that order after implementation;
packaging qualification uses `pnpm release:check`. Independent review must verify
the diff relaxes only destination syntax and preserves recovery gates. No test
needs a production database. No new live behavior is claimed until observed and
recorded; day-long, physical-subnet and reboot acceptance gates remain open.

## Risks and mitigations

The eligibility change allows an operator to suppress a row with invalid address
syntax, but cannot verify their reconciliation. Preserve explicit exact-row
approval, the existing uncertainty warning, immutable audit and no-resend rule.
Never infer consent from a peer message or apply dispositions during upgrade.

Shared schema evolution could eventually make historical and outbound payloads
differ beyond address syntax. Keep the override visibly local, document the
intended difference, and review non-address negative tests when either schema
changes. Existing bounds contain inspection and retained audit resource use.

Corruption may coexist with an invalid destination. Retain independent envelope,
replay, owner and observation checks; successful address relaxation alone is not
sufficient eligibility. Full raw-state revision and transactional revalidation
continue to prevent applying a preview to changed evidence.
