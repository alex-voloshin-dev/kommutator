# ADR 001 — Held private directories and namespaced records

## Context

N03 needs bounded private file access on Windows/macOS/Linux without exporting arbitrary
syscalls or hardcoding future grant/runtime record policy. N02 lease path checks alone do
not provide complete filesystem and ancestor-security verification.

## Decision

Retain verified native ancestor handles, revalidate identities/security for each operation,
restrict supported local filesystem types, and map validated namespace/key pairs injectively
to flat private filenames. Reserve descriptor/lock leaves outside the generic record API.

## Alternatives considered

- Node path operations after lstat are simpler and portable, but create check/open races and
  cannot enforce Windows native ancestor/DACL/reparse semantics. Rejected at this boundary.
- Exactly four fixed record slots are easy to audit but prematurely constrain variable grant
  and recovery records and invite future arbitrary-path escape hatches. Rejected.
- Arbitrary paths relative to a directory support nested records but expand traversal, ACL,
  alias and reserved-file policy. Flat validated namespaces meet known needs with less risk.
- Permit all filesystems reporting local: maximizes compatibility but accepts unqualified
  locking, ACL and persistence semantics. Start restrictive and extend with native evidence.

## Consequences

More native verification code and restrictive installation paths; explicit refusal for unknown
security/filesystem behavior. Domain authorization stays in higher layers. Existing N02
signatures and active Linux behavior remain unchanged. Target fixtures are mandatory.
