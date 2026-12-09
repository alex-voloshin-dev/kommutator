---
type: release
feature: daily-dec09-0200
status: draft
version: 0.20.0
changelog:
  - "Add opt-in bounded hub phase diagnostics and dormant native client foundations."
  - "Add a constrained hub-side shared Desktop source record, without activating a Desktop client."
  - "Allow explicit disposition of coherent historical malformed-address outbox records."
  - "Clarify offline topic routing and exact-row blocked-outbox guidance."
  - "Update ws and cross-spawn to patched dependency versions."
breaking: []
---

# Kommutator 0.20.0 refreshed daily candidate

Prepared on 2026-12-09 from the private December 2 candidate plus merged
`origin/main` `86c8d8c7275c81dc5ccc5b454b3855bdee8311a2`. This draft is not
qualified for publication. The previous private archives and their checksums
were produced from a different source head and are invalid for this candidate.
There is no public tag or release for 0.20.0. Follow the one-release-per-
America/New_York-day rule and publish only at the end-of-day decision.

## Added

- Bounded, disabled-by-default hub phase diagnostics for dispatch, transaction
  and reply submission. This can help investigate a specific stall; it does
  not prove delivery, commit or the cause of historical availability failures.
- Dormant native Windows/macOS foundations: experimental schemas, process and
  profile primitives, and target test infrastructure. These do **not** enable
  Windows/macOS Claude or Codex clients, an installer, signed bootstrap,
  native idle wake or supported Desktop integration.
- Hub-side constrained shared Desktop source storage and routing groundwork.
  No local grant path or real Desktop chat acceptance is qualified; the
  production daemon does not activate this source type.

## Fixed and security

- Operator-controlled disposition accepts otherwise coherent retained sends
  containing historical malformed address syntax. New sends retain strict
  validation. The original rows, replay identity and audit remain preserved;
  no automatic resend or disposal is performed.
- `ws` is updated to 8.23.1 and `cross-spawn` to 7.1.2.
- Bounded hook and IPC diagnostics preserve more failure evidence without
  changing the 90 ms IPC timeout, 140 ms hook entrypoint timer or temporary
  300 ms full-process test limit.
- Operator and MCP guidance explains that direct handles require a non-gone
  recipient, while a subscribed topic can retain messages for the original
  absent hub session. Senders must also be topic members; moving from direct
  to topic delivery can widen the audience. The daemon health issue and
  deployment readiness check remain unchanged, and no blocked work is
  automatically disposed or resent.

## Compatibility and limits

The hub database moves from schema 8 to 9 while the daemon state remains
schema 6 and the active runtime contract remains 4. Back up and verify before
cutover; do not roll back a migrated database to old code. The existing Linux
CLI/hub path remains the supported production route.

Issues #9, #19, #22 and #25 remain open. The storage observer's synthetic
low-load cells captured their injected stalls, but overload cells lost useful
intervals; two measured pairs had p99 increases above 13% and enabled CPU
totals were roughly 5.6–7.4% higher. Production workload coverage and root
cause are not established. See the [storage qualification](../storage-phase-diagnostics/qa.md).

Day-long delivery, physical subnet deny, unattended Windows reboot/logon,
other-platform release bundle execution, real Desktop conversations and native
idle wake remain unvalidated. A passing exported synthetic E2E must not be
reported as any of those gates.

## Pending release gates

- Merge the independently reviewed 2026-12-09 feedback guidance candidate
  after its exact-head CI passes, then requalify this refreshed release head.
- Rebuild and run ordered build, typecheck and workspace tests on the final
  exact source head. Run `pnpm release:check`, audit/integrity, clean-PATH and
  exported synthetic E2E. Preserve any first failures and their causes as
  unknown until evidence explains them.
- Obtain independent review/QA and exact-head branch, PR and tag CI/secret
  checks. Generate new matching archives and checksums from that head.
- Publish immutable assets before merging any catalog references to them;
  verify anonymous downloads and real clean Claude/Codex installations.
- Announce maintenance, stop and drain the deploy timer, verify its lock,
  execute pinned local cutover, check hub/daemon/MCP versions, contract,
  database and backup integrity, connectivity, caller and queue, then restore
  the timer. Announce the actual result in `kommutator-feedback`.

The December 2 [candidate](../daily-dec02-0200/release.md) documents the
earlier passed gates and false-positive artifact scan, but none of its private
archive hashes or exact-head qualification applies to this refreshed source.
