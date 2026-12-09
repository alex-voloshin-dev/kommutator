# ADR 001 — Two ancestor-only ACL exceptions

## Context

N03 rejects every Linux extended access/default ACL and every nonempty macOS ACL.
Retained Linux evidence shows an otherwise admissible existing chain refused because
`/home` carries a default inheritance template. The macOS probe at `8f82a25`, run
`47469421784`, observed a home deny entry and absent ACLs represented by null/ENOENT,
independently confirmed by held-descriptor metadata. The absent-ACL admission correction
is separate from this policy. Neither observation authorizes broad ACL acceptance or a
native support claim.

## Decision

Adopt the precise ancestor-only classifiers in [the design](tech-design.md): a bounded
Linux default template restricted to owner/current-user/root and nonwritable base group/
other entries, and a single explicit macOS everyone deny-delete ACE with zero flags.
Keep current-access ACL refusal on Linux and empty-ACL requirements on all private objects.
Every selected child is verified separately. Windows policy and all ownership, filesystem,
held-chain, CAS and uncertainty contracts remain unchanged.

Internal and external round-2 review approved this decision. The Darwin absence correction
needs its own target validation. The deny exception additionally requires exact full-mask
permission comparison and bounded public external-serialization equality against a freshly
constructed permitted ACL; unknown-bit preservation controls are mandatory. A structural
`acl_valid` result or checks of only familiar flags cannot authorize acceptance.

## Alternatives considered

- **Keep blanket refusal and require an alternate profile.** Least code and a valid supported
  failure; retained as the fallback. Rejected as the only route because it conflates the
  observed Linux inheritance template with current access and rejects a narrow non-granting
  Darwin ancestor form. It could require users to choose a different profile despite safe
  existing ancestors, while still requiring a separate fix for empty-ACL API behavior.
- **General effective-access evaluation.** Would admit additional masked access ACLs and
  richer deny lists, reducing compatibility refusals. Rejected here because group membership,
  inheritance and ordered ACE evaluation exceed the demonstrated need and enlarge the
  security-sensitive implementation. Such support requires another amendment.
- **Accept all default ACLs and all deny-only ACLs.** These forms often do not grant current
  ancestor access. Rejected as unnecessarily broad: unknown flags, unfamiliar principals,
  child inheritance and future API use still need explicit treatment. Recognized bounded
  forms make refusal and tests precise.
- **Strip ACLs or loosen modes during setup.** Rejected because it changes operator policy,
  can affect unrelated state and violates N03's no-repair contract.

## Consequences

The policy can address the observed Linux template and the exact reported Darwin ancestor
ACE without accepting grants on private state. Some safe ACLs still refuse, including
private deny-only ACLs and masked inherited access ACLs. Setup retains explicit alternate
profile selection without automatic relocation or migration. Native parsing, real default
chains and second-account denial require tests; prior failures remain evidence, not waived
gates. No code, production permissions or release artifacts change in this design phase.
