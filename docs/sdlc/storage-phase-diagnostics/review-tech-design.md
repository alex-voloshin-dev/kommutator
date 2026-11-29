---
type: review
feature: storage-phase-diagnostics
status: draft
review_decision: proceed
date: 2026-11-29
---

# Storage phase diagnostics design review record

Scope: [technical design](tech-design.md) and [ADR 001](adr-001-bounded-phase-evidence.md).
This record preserves design review history; it is not runtime validation or implementation
approval. Final skeptical verification of the latest minor corrections remains pending with
the orchestrator. The technical design retains `review_decision: proceed` until that gate.

## Review history and resolution

| Round / source | Finding and disposition |
| --- | --- |
| Initial skeptical review, relayed by orchestrator | Major: unawaited async filesystem requests can extend process lifetime. Revised lifecycle explicitly preserves domain server-close independence only, accepts opt-in natural-exit limitation and requires real-exporter subprocess checks. Minor: record schema could not express required metadata. Added closed discriminated variants, bounded counters/anchors/summary and oversize loss attribution. |
| External round 1, reviewer verdict `changes` | Confirmed lifetime and schema issues above. Also identified approximately 18 records/request against 63 phase records/second and saturation near nine seconds at 10 RPC/s. Added workload/coverage acceptance distinct from overhead, then refined scope in round 2 below. |
| Second skeptical review, relayed by orchestrator | Major: requiring >=95% useful coverage at 5/10/50 transactional RPC/s made the proposed capacity knowingly unqualifiable. Resolved by explicitly selecting low-load first: paced 1/2-RPC/s useful qualification; 5/10/50 overload safety characterization only. Higher, burstier or unknown expected load excluded; higher-load capture needs a separate design. Added bounded stall pacing and byte-budget calculation. |
| External round 3, reviewer verdict `approve` with two minors | Dispatch ordinal returned only on success failed fallback correlation, and ordinary notification wording omitted existing fallback sends after throwing RPC error callbacks. Verified against `server.ts` and `rpc.ts`; changed to a server-retained optional token passed into dispatch, observed primary/fallback attempts and preserved existing callback exception behavior. Added equivalence fixtures. |
| External round 3, second minor | Successful invocation can precede failed result serialization and error-response encoding in the existing catch. Verified against `rpc.ts`; specified invoke-ok/encode-throw followed by separate error-response encoding without changing catch scope, and required that distinction in the fixture. |

The architect directly read the external round 1 and round 3 verdict logs supplied by the
orchestrator and verified the two round 3 source paths. Skeptical review findings above are
recorded from the orchestrator's messages, not represented as independently executed reviews
by the architect. Private review execution logs remain outside the repository. The external
round 3 approval preceded its two minor corrections; this record does not claim that reviewer
has re-reviewed those edits.

## Remaining gates

Final skeptical verification approved the source correspondence of retained correlation,
fallback behavior and encode-failure phases. Handoff validation is recorded by the
orchestrator; this is design approval, not runtime qualification.
All acceptance cases in the design are future implementation requirements. No runtime code,
schema, service configuration, deployment or collection changed during this design work;
no build, typecheck, runtime test or live performance result is claimed here. Production
enablement still requires passing low-load coverage, overhead, privacy and failure-isolation
tests and a measured workload within that scope. Existing availability, day-long, subnet,
reboot and vendor acceptance gaps remain open.
