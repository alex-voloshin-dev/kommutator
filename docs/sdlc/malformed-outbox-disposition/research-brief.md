---
type: research-brief
feature: malformed-outbox-disposition
status: draft
date: 2026-12-02
review_decision: proceed
sources:
  - packages/agentd/src/dispositions.ts
  - packages/protocol/src/schemas.ts
  - docs/DESIGN.md
  - docs/sdlc/outbox-disposition/tech-design.md
  - "kommutator-feedback message ee2f60be-c1cd-4b26-80e5-16041a631102, 2026-11-29"
---

# Historical invalid destinations and operator disposition

## Question and evidence

Feedback from f4ai-think on November 29 (topic `kommutator-feedback`, complete
message ID `ee2f60be-c1cd-4b26-80e5-16041a631102`, read by the maintainer) reports eight retained sends with bare
destinations and RPC -32602 errors, rejected by inspect as malformed-record.
Those remote rows have not been inspected; the report is not proof of their full
contents or previous remote outcomes. No real row is authorized for disposition
by this implementation task.

Internal source inspection at `2bdc0d4` identifies a matching mechanism:
[disposition preview](../../../packages/agentd/src/dispositions.ts) parses sends
with the current message.send method, which uses OutboundMessage and SendAddress.
Invalid destinations throw before replay metadata is populated and, for otherwise
eligible rows, become malformed-record; earlier in-flight/missing-owner reasons
retain precedence. [Protocol schemas](../../../packages/protocol/src/schemas.ts)
already distinguish historical Message records (bounded address strings) from
new OutboundMessage syntax validation. [DESIGN](../../DESIGN.md) explicitly
preserves historical payloads and replay keys when rejecting new bad addresses.

## Options and recommendation

- Keep rejecting: safe but leaves obsolete address errors without an operator path.
- Parse only replay metadata: broader than necessary; would accept corrupted bodies.
- Use historical Message only for retained send inspection: preserves envelope,
  message bounds, replay UUID, owner and observation checks, relaxing address syntax
  only. New send admission still uses OutboundMessage.
- Gate that relaxation on RPC -32602: narrower and aligned with the reported case.
  Code-independent eligibility is an alternative policy inference from the existing
  contract, which accepts any retained RPC rejection without treating it as proof
  of non-commit. No other address-rejection code has been observed in this report.

Recommend historical Message validation only within local disposition, with
explicitly documented address-syntax exception. No generic malformed-record
override, schema migration, resend or deletion. This policy intentionally extends
beyond the report's -32602 case, while preserving the existing RPC rejection gate;
tests of other codes validate the proposed policy, not additional field incidents.
The [released design at 2bdc0d4](https://github.com/alex-voloshin-dev/kommutator/blob/2bdc0d4d2ed540534c0c8765a059b77c95898fdf/docs/sdlc/outbox-disposition/tech-design.md)
requires current-schema parameters. The [working design](../outbox-disposition/tech-design.md)
now links the implemented, unreleased amendment; this research brief is not
qualification evidence.
Independent security review must
verify that replay, identity, CAS, audit and in-flight guards remain intact.

## Required proof and limits

Reproduce old bare-address refusal in disposable tracked and untracked fixtures.
Verify operator disposition preserves raw rows, replay keys and observations,
produces an immutable audit, makes no outbound call and replays its request across
restart. Keep corrupt JSON/envelopes, invalid replay keys, missing owners,
contradictory observations, active work and unsupported methods rejected.
New-send invalid-address tests must continue passing. No real queue or remote
database is changed. Historical invalid syntax is not proof of non-commit.
