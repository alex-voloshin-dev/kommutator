# ADR 001: Historical address validation for local disposition

Status: accepted and implemented, unreleased (2026-12-02).

## Context

Retained sends with old bare destinations can have valid replay and ownership
evidence but fail disposition inspection through current outbound address syntax.
The protocol deliberately separates historical `Message` from `OutboundMessage`.
The operator action suppresses local attempts while retaining remote uncertainty;
it never retries, corrects or certifies the original request.

## Decision

Use historical `Message` only as the nested message validator in the existing
strict retained-send schema in `Dispositions.preview`. Preserve all non-address
validation, replay UUID and owner/observation linkage, RPC-blocked eligibility,
full raw-state CAS, in-flight/waiter exclusions and immutable bounded audit.
New send admission remains syntax-strict. Do not special-case RPC -32602: the
code is last-attempt evidence, not a guarantee of remote non-commit.
See [the technical design](tech-design.md) for the validation matrix and unchanged
transaction, restart and explicit operator authorization contracts.

## Alternatives considered

- **Keep current validation.** Preserves the released eligibility rule and needs
  no change, but leaves the reported historical rows without a supported operator
  path despite intact recovery evidence.
- **Accept only a replay/identity envelope.** Could support a wider range of
  historical business errors, but unnecessarily accepts corrupted message fields
  and expands the recovery contract beyond the observed address problem.
- **Permit invalid addresses only for RPC -32602.** Narrows the initial accepted
  set, but couples local recovery to a rejection classification without proving
  non-commit; other codes can coexist with historical invalid syntax. The existing
  RPC-blocked gate plus exact operator choice supplies the intended boundary.
- **Rewrite addresses or resend.** Might complete some intended work, but guesses
  recipients and can duplicate remote effects. It changes intent and replay
  semantics rather than recording an operator's local disposition.

## Consequences

Old bare destinations become eligible only when every remaining recovery gate
passes. No storage or wire migration is required, and original payload bytes and
replay keys remain untouched. Other corruption still fails closed. The historical
schema must continue to differ from outbound validation only in address syntax
for this decision to remain narrow; future schema edits require review.
Production disposition still requires separate explicit approval for exact rows;
neither the implementation task nor peer reconciliation establishes that consent.
