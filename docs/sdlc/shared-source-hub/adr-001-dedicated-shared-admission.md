# ADR 001 — Dedicated shared admission with common replay and ownership

## Context

N10 requires an explicit shared branch, immutable identity scope, legacy visibility and
negotiated compatibility; the parent design did not name the hub method. Current generic
parsers can strip unknown fields and registration snapshots precede scope metadata.

## Decision

Use strict `session.shared.upsert` and keep global registration replay keys. Gate acting
shared owners and shared-recipient notifications on connection negotiation. Preserve common
handlers for message, receipt, membership and CAS semantics. Add storage scope/kind and a
registered-result union without changing ordinary input Session. The exact contract is in
[the design](tech-design.md).

## Alternatives considered

Extending ordinary upsert with a scope discriminator would reuse the method but risks silent
fallback through legacy stripping parsers and contradicts the dedicated-path requirement.
Separate shared methods for every operation would make boundaries explicit but duplicate
membership/receipt/replay rules; common owner validation provides one auditable boundary.
A separate registration-key namespace simplifies branch lookup but permits one retained key
to create two identities after misrouting; global keys fail that mistake closed.
Rejecting all old peers or hiding shared rows avoids semantic ambiguity but breaks the
required legacy addressing/listing contract. Gate the acting owner, retain immutable labels.
Filtering shared IDs out of legacy resync would avoid a batch error but hides an invalid
owner assertion; validate the full batch before output, as the current contract does.

## Consequences

Hub capability support can ship independently; actual grant-authorized clients cannot ship
until local admission is integrated. Feature negotiation remains a compatibility signal,
never a security credential. Legacy names provide a visible sharing cue but do not teach
old clients common-state semantics; real installed-client qualification remains necessary.
Storage migration and notification eligibility need focused tests. Historical ordinary
journal results require careful defaulting without weakening shared discriminator validation.
