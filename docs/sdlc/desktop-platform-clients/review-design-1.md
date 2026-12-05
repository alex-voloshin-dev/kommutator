---
type: review
target: docs/sdlc/desktop-platform-clients/tech-design.md
iteration: 1
status: complete
verdict: approve
findings: []
review_decision: proceed
date: 2026-12-04
---

# Shared-source architecture amendment — final aggregate

The December 4 amendment passed independent design review and the external technical
reviewer lens (run 19895), both with approve verdicts, as reported by the coordinating
maintainer. This is the first review round of the amendment, not a claim that the original
design needed only one round. The approved PRD input is commit `15739d3`.

The external lens identified one nonblocking wording issue, verified against the hub:
`session.gone` does not stop topic delivery capture or erase subscriptions. Section 6.4
and ADR006 now distinguish stopped live notifications/direct addressing from continued
topic capture. Revoked backlog may be read after explicit re-enable; retired sources can
continue accumulating topic deliveries. No pruning/unsubscribe behavior is implied.

The design preserves conversation-mode CLI fences, adds only explicitly configured shared
admission, and specifies private grants, peer binding, stable operation ownership,
revocation/admitted-work races, project retirement and compatible public scope/kind.
The existing vendor enum and mandatory shared handle prefix avoid unnecessary legacy
session-list rejection; actual old-parser compatibility remains a required test.

The design handoff schema readback passed. `review-decision --verdict approve --iteration 1
--gate-green yes` returned `proceed`; final readback reports ready. Whitespace checks passed.
No source behavior, runtime/configuration changes, native acceptance, release or deployment
were performed in this phase. DESIGN §19 and PROTOCOL/executable schema amendments precede
behavior implementation. Native platform, CLI/GUI and compatibility gates remain required.

## Earlier design review history (retained evidence)


# Architecture review — final aggregate

Final verdict: approve as a proposed, explicitly gated architecture. This is not
implementation readiness for every application or native support certification.

## Independent lenses and preserved revision history

The architect produced the design and four ADRs from the reviewed PRD. An independent
correctness reviewer, independent security reviewer and external technical reviewer
examined the artifacts. The internal review used five rounds, within the user's six-round
budget; the external lens ran three times, and security reviewed three versions.

- Initial internal/security review found an offline backup race with legacy launchers,
  unsafe wording about absent admission results, bootstrap convergence and trust-root gaps.
  External round 1 approved without findings; it did not establish absence of these defects.
- Target-owned backup/migration, explicit publisher identity, initial-profile CAS and
  post-dispatch uncertainty resolved those findings.
- Internal round 2 required distinct first-setup, ordinary-restart and activation paths,
  with raw pre-migration SQLite backup before constructors that migrate. Round 3 approved.
- External round 2 found that paused legacy socket unlink and pre-migration crashes evade
  new leases, and that the hub replaces connections sharing Config.host. The design now
  requires persistent legacy-producer quiescence or rejects migration; fresh environments
  require distinct stable host IDs and known-collision preflight without atomic claims.
- Windows job inheritance and policy-permitted independent process lifetime were added
  from primary OS documentation. Native application-close behavior remains untested.
- Internal round 4 identified reasonless displaced-socket termination and execution-OS
  ambiguity. Round 5 approved the explicit environment definition and unresolved bounded-
  reconnect design/qualification gate. No complete collision-detector claim remains.

External round 3 approved without findings; it preceded the final narrow limitation
clarification. The final internal review approved that clarification and plan consistency.
The final security verdict approved the amended boundaries; see [security review](security-review.md).

## Validation and limits

PRD/design handoff schemas, plan task graph, local Markdown link paths/anchors, code-fence
balance and whitespace checks pass. The knowledge vault validates. Review-decision
returns proceed. No implementation tests, native GUI probes, package installations,
runtime changes, service restarts or release were performed for this documentation work.

Open gates include exact app conversation/project authority, OS/build/signing qualification,
reasonless replacement recovery policy and its race tests, plus the existing broader
day-long/subnet/reboot/wake gates. The implementation plan retains these conditions.
