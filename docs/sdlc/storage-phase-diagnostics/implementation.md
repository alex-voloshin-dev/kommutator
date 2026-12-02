---
feature: storage-phase-diagnostics
status: draft
candidate: 55249cf2a525bf26f00ba951657220a4c57d29bb
date: 2026-12-02
summary: Implement bounded optional hub phase observations without changing synchronous storage or domain outcomes.
files_touched:
  - packages/hub/src/phase-recorder.ts
  - packages/hub/src/phase-exporter.ts
  - packages/hub/src/context.ts
  - packages/hub/src/rpc.ts
  - packages/hub/src/server.ts
  - packages/hub/src/index.ts
  - packages/hub/tsup.config.ts
  - packages/hub/test/phases.test.ts
  - packages/hub/test/phase-equivalence.test.ts
  - packages/hub/test/phase-exporter.test.ts
  - packages/hub/test/phase-transport.test.ts
  - packages/hub/test/fixtures/phase-lifecycle.mjs
  - spikes/storage-phase-cell.mjs
  - spikes/storage-phase-analysis.mjs
  - spikes/storage-phase-analysis.test.mjs
  - spikes/storage-phase-terminal.mjs
  - spikes/storage-phase-terminal.test.mjs
  - spikes/fixtures/storage-phase-terminal-child.mjs
  - docs/DESIGN.md
  - docs/sdlc/storage-phase-diagnostics/qualification.md
  - docs/sdlc/storage-phase-diagnostics/terminal-ipc.md
tests:
  - Ordered workspace gates and packaging passed as recorded in independent QA.
  - Four 300-second low-load cells passed useful-coverage qualification.
  - Six 300-second overload cells passed safety-only qualification.
  - Five paired overhead runs passed the declared throughput/p95 comparison; tail and CPU costs are disclosed.
assumptions:
  - The reviewed technical design is the implementation specification; no separate PRD exists.
  - Qualification uses synthetic Linux loopback workloads and disposable databases.
  - Unknown production peak rate, burstiness and mix prohibit production capture.
---

# Bounded hub phase observations

Status: source candidate implemented and independently qualified in the declared synthetic envelope. Released
and deployed baseline remains 0.19.2. This document records implementation and observed
synthetic evidence, not a release, rollout, production capture or availability repair.

## Behavior and preserved contracts

The hub can observe dispatch/decode/invoke/encode, transaction/BEGIN/body/COMMIT/ROLLBACK
and local reply submission. Dispatch-local ordinals survive existing fallback response
paths; nested synchronous scopes restore the outer context and suppress descendants
past depth eight. Errors, RPC replies, notifications, callbacks and send attempts retain
the existing behavior. Transaction error precedence preserves the existing primary and
rollback AggregateError contract. There is no await inside a transaction, new storage
owner, SQL tuning, schema/version change, new retry or recovery decision.

Replay keys, author sequences, board CAS/history, membership, post-commit events,
read receipts and replacement-host fences remain unchanged. Local reply submission
is not a peer receipt. Missing COMMIT evidence does not establish non-commit.

## Privacy and resource contract

Capture is disabled by default. Standalone startup requires both
`KOM_HUB_PHASE_DIAGNOSTICS=1` and `KOM_HUB_PHASE_DIAGNOSTICS_FILE` naming a new absolute
file in an existing private directory outside the source tree and database files.
Exclusive asynchronous mode-0600 creation rejects existing files/symlinks; header
completion precedes capture. Open/configuration failure leaves hub startup usable,
with a static warning that omits paths, values and exception text.

Records contain only the closed version-1 schema: static phases/method enums, local
numeric ordinals, random capture nonce, bounded counters, monotonic time and wall-clock
anchors, process PID and sanitized release version. No payloads, SQL, request IDs,
domain identities, paths, credentials or arbitrary errors enter the capture. Unknown
methods map to `unknown`. Diagnostics never use normal application error callbacks.

The numeric ring holds 1,024 slots (72 KiB allocated, below the 128-KiB ceiling), with
drop-new behavior and saturating counters. A one-second unref'ed drain exports at most
64 records, each <=512 encoded bytes including newline, and <=32 KiB per batch. Counters
and due minute anchors consume that capacity. At most one asynchronous write is pending.
Collection ends at one hour or 8 MiB, including outstanding bytes and a reserved 1 KiB
for one best-effort summary. There is no synchronous diagnostic write, fsync, rotation,
retry queue or automatic restart. Pre-submit serialization/metadata failure accounts for
removed records as well as the remaining ring; oversize discards are counted once.

Server close does not await diagnostic I/O. Outstanding OS filesystem operations can
still extend natural process lifetime. A blocked main thread cannot drain its recorder;
process death can lose the tail. Sequence metadata may precede older pending phase
records, so only the complete final sequence set supports loss reconciliation.

## Validation observed

Independent [QA](qa.md) records successful frozen installation, ordered build/typecheck
and 1,084 workspace tests, then the full release check including 163 script tests,
integrity, clean-PATH and synthetic exported-plugin E2E. The 17 analyzer/terminal tests
are a separately invoked gate, not part of those 163 script tests. These are synthetic
Linux x64 checks, not actual vendor conversation acceptance.

All four first-attempt 300-second useful-coverage cells passed: mixed and transactional
at 1 RPC/s (300/300 each), and at 2 RPC/s (600/600 each). Every cell retained 100% complete
dispatch/BEGIN/body/COMMIT intervals and all ten injected 250-ms stalls within two
successful drains. Loss counters were zero and peak pending sink I/O was one. Non-
transactional dispatch coverage was separately 101/101, 1/1, 201/201 and 1/1; transactional
dispatch coverage was 203/203, 303/303, 403/403 and 603/603. Capture sizes, in that order,
were 894,297, 1,066,632, 1,735,550 and 2,081,307 bytes.

All six overload cells have complete safety-only evidence. They preserve request/domain
outcomes and resource/loss accounting, not useful busy-incident coverage:

| RPC/s and mix | Responses | Full / shutdown loss | Dispatch pair coverage | Stall pairs |
| --- | ---: | ---: | ---: | ---: |
| 5 mixed | 1500/1500 | 3214 / 892 | 78.125% | 9/10 |
| 5 transactional | 1500/1500 | 7252 / 854 | 61.636% | 4/10 |
| 10 mixed | 3000/3000 | 26207 / 899 | 38.249% | 1/10 |
| 10 transactional | 3000/3000 | 34207 / 836 | 30.526% | 4/10 |
| 50 mixed | 15000/15000 | 210207 / 836 | 7.638% | 4/10 |
| 50 transactional | 15000/15000 | 250207 / 836 | 6.092% | 3/10 |

The first six complete cells (four low-load and two 5-RPC/s overload) retain protocol-1
terminal reports. The remaining four overload passes use the bounded protocol-2 parent
ACK. Independent review accepted that separation: the change occurs after measurement
and diagnostic finalization. Original result hashes and source distinctions remain in
[terminal-ipc.md](terminal-ipc.md) and the private qualification manifest.

The first 10-RPC/s mixed attempt remains inconclusive: 3,000 responses and a capture
summary were present, but the parent lacked the final resource/domain report. Controlled
Node26.13 reproduction established a relevant large-message send/disconnect loss mechanism;
it did not reconstruct that lost payload or diagnose a production outage. The subsequent
full-duration pass is a new attempt, not a relabelling of the original. Earlier lifecycle,
fixture-ID and terminal-test failures remain recorded in QA and implementation reviews.

## Performance and remaining interpretation limits

All five interleaved 300-second enabled/control pairs passed the original comparison.
Median achieved-throughput loss was 0.00014184%; median p95 increase was 1.81306%,
within the 5%/10% limits without threshold-crossing noise. This paced workload measures
completion throughput, not maximum capacity. In pairs 3 and 4, p99 increased by
13.385% and 13.271%; other pairs did not show that increase. CPU totals were about
5.65–7.41% higher; RSS differences ranged from -0.20 to +1.21 MiB. The design defines
no numeric p99/CPU/RSS-delta threshold; these are disclosed costs, not zero-overhead
claims or evidence of general production suitability. Fixed recorder/export bounds
passed separately. See the complete per-pair values in [QA](qa.md).

Earlier review found false-positive qualification paths: opposite mode/complete exit
validation, independent domain/loss/resource checks, duplicate interval rejection and
clock-jump uncertainty needed strengthening. A later review found uncounted pre-submit
discard and a nominal-window throughput denominator that hid completion tails. These
were corrected with negative controls before sustained qualification. Internal and
external review rounds 3 and 4 approved the resulting changes; the final review
artifact retains the decision while Git history retains earlier review rounds.

Production capture additionally requires a measured peak rate, burstiness and method/
transaction mix covered by a passing low-load cell and ordinary maintenance authorization.
Higher, burstier or unknown loads remain excluded. Phase durations include scheduling/GC;
external correlation requires verified process lifetime and clock uncertainty. Conflicting
anchors and unbracketed tails remain unknown. Issue #22 remains an unresolved availability
investigation; worker/kernel/durability changes, day-long delivery, subnet, reboot,
native-vendor and other-platform acceptance remain separate gates.
