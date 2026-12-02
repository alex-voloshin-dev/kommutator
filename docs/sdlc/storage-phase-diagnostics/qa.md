# Independent QA: bounded storage phase diagnostics

Date: 2026-12-02. Final verdict: **pass for the scoped synthetic qualification**.
No production capture, deployment, release or historical incident resolution is implied.
QA added no tests and changed no production source or assertions.

## Revisions and evidence retention

- Initial candidate/runtime: `9c2d2a47b124ec6903135a56ba279e26cb007d42`.
- Final qualification harness: `55249cf2a525bf26f00ba951657220a4c57d29bb`.
- `git diff --quiet` confirmed no changes under `packages/` between those revisions.
  The continuation changes qualification terminal IPC plus reviewed scanner/docs files.
- Six complete protocol-1 cells are retained on their original revision after independent
  comparability review. Fourteen protocol-2 cells ran on the final revision, including a
  full-duration new attempt of the previously inconclusive 10-RPC/s mixed case.
- All seven original result hashes, including the failed result, matched the manifest in
  [terminal-ipc.md](terminal-ipc.md). No result or capture was overwritten or relabelled.

## Coverage assessment and executed gates

QA independently inspected the design, runbook, recorder/exporter tests, transaction/wire
comparison fixture, transport callbacks/host replacement and child lifecycle tests. Coverage
checks disabled/enabled/faulting paths, byte-identical RPC output, replay/sequence/receipt and
board state, exception identity, reentrant scopes, recorder/sink failures, resource limits,
private exclusive output, lifecycle timing, canary redaction and killed-child tail loss.

On each candidate, frozen installation and ordered `pnpm -r build`, `pnpm -r typecheck`,
`pnpm -r test` passed. Each workspace run passed **1,084 tests**: 41 protocol, 276 hub,
359 agentd and 408 CLI. Full `pnpm release:check` passed on both revisions, including
**163 script tests**, audit/integrity, clean-PATH smoke and synthetic exported-plugin E2E.
QA used normal umask 022 and separately created private logs; no qualification gate failed
in these two ordered/packaging executions.

The initial manual analyzer gate passed 10 tests. The continuation manually ran
`node --test spikes/storage-phase-analysis.test.mjs spikes/storage-phase-terminal.test.mjs`:
**17 passed**. These spike tests are separate from the 163 script tests in standard CI.
Earlier engineer failures and the sustained-cell failure remain recorded below.

## Low-load qualification

Four first-attempt 300-second cells passed with 100% complete dispatch, BEGIN, body and
COMMIT intervals. Every injected stall was paired within two successful drain ticks.
Loss counters were zero and peak pending sink I/O was one in each cell. Independent QA
also separated transactional and non-transactional dispatch counts, including setup hello.

| Rate / workload | Responses | Transactional pairs | Non-transactional pairs | Stall pairs | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 / mixed | 300/300 | 203/203 | 101/101 | 10/10 | 894,297 |
| 1 / transactional | 300/300 | 303/303 | 1/1 | 10/10 | 1,066,632 |
| 2 / mixed | 600/600 | 403/403 | 201/201 | 10/10 | 1,735,550 |
| 2 / transactional | 600/600 | 603/603 | 1/1 | 10/10 | 2,081,307 |

## Overload safety characterization

All six 300-second rate/mix cells passed safety-only checks: exact request accounting,
zero missed arrivals/RPC failures, validated domain outcomes and loss/resource accounting.
Every new protocol-2 terminal report was received and acknowledged. All cells saturated;
peak pending sink I/O remained one. Loss is substantial: none qualifies useful capture
at these rates, and no >=95% or all-stalls assertion is claimed for overload.

| Rate / workload | Protocol | Responses | Full-ring loss | Shutdown loss | Dispatch coverage | Stall pairs | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 / mixed | 1 | 1500/1500 | 3,214 | 892 | 78.125% | 9/10 | 3,518,658 |
| 5 / transactional | 1 | 1500/1500 | 7,252 | 854 | 61.636% | 4/10 | 3,607,798 |
| 10 / mixed | 2 | 3000/3000 | 26,207 | 899 | 38.249% | 1/10 | 3,530,486 |
| 10 / transactional | 2 | 3000/3000 | 34,207 | 836 | 30.526% | 4/10 | 3,631,194 |
| 50 / mixed | 2 | 15000/15000 | 210,207 | 836 | 7.638% | 4/10 | 3,568,708 |
| 50 / transactional | 2 | 15000/15000 | 250,207 | 836 | 6.092% | 3/10 | 3,660,633 |

## Five paired overhead runs

Ten serial 300-second cells used 2 RPC/s, the same mixed workload and no injected stalls.
All completed 600/600 requests with matching domain outcomes. Enabled captures had valid
completion, loss accounting and resource bounds; controls were validated independently.
The generic stall-coverage verdict for an enabled no-stall cell is inconclusive by design;
these cells use the separate complete-evidence checks and five-pair overhead comparator.

The comparator ran **once**, after all five pairs, and returned **overhead-pass**.
Median achieved-throughput loss was **0.00014184%** (limit <=5%);
median p95 increase was **1.81306%** (limit <=10%).
No pair crossed either boundary, so the defined noise gate did not return inconclusive.

| Pair | Enabled p95 ms | Control p95 ms | p95 change | Enabled p99 ms | Control p99 ms | p99 change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 9.281706 | 9.617402 | -3.4905% | 13.063826 | 16.584858 | -21.2304% |
| 2 | 9.077002 | 9.211092 | -1.4557% | 14.352746 | 14.205339 | +1.0377% |
| 3 | 9.124990 | 8.904789 | +2.4728% | 14.592045 | 12.869428 | +13.3853% |
| 4 | 9.419267 | 9.069582 | +3.8556% | 15.886461 | 14.025152 | +13.2712% |
| 5 | 9.136487 | 8.973787 | +1.8131% | 15.485936 | 15.865664 | -2.3934% |

P99 was inspected separately: pairs 3 and 4 showed increases above 13%, while other
pairs differed in both directions. The slowest-request inspection retained method and
elapsed-time evidence for both modes; it does not establish a causal performance change.
No p99 threshold was specified or invented, and the p95 gate does not erase these tails.
Enabled child CPU totals ranged 4.191228–4.288651 seconds and final RSS
86.043–86.938 MiB.
Control child CPU totals ranged 3.932772–3.996393 seconds and final RSS
84.996–86.246 MiB.
Paired enabled CPU totals were 5.647%–7.411% higher; final RSS
deltas ranged -0.203–+1.207 MiB. These measured observer costs are retained
alongside the accepted throughput/p95 limits, not presented as zero overhead.
Raw per-pair p50/p95/p99, CPU/RSS, throughput and exported bytes remain in the machine
summary. This measures the specified offered load, not maximum hub/storage capacity.

## Preserved failures and repair limits

These are historical attempts, superseded only as current execution state, never erased:

1. The engineer's earlier hub fixture run was 43 passed/2 failed before lifecycle fixture
   repairs; an early short cell used invalid minimum-length fixture IDs. Their later passes
   do not make those initial executions green.
2. The first protocol-1 10-RPC/s mixed 300-second cell completed 3,000/3,000 responses,
   exited 0 and wrote a capture summary, but omitted `closed` evidence. The analyzer correctly
   returned inconclusive; QA stopped before remaining cells. This original result remains
   inconclusive even though the later complete protocol-2 attempt passed.
3. The engineer's controlled large-report reproduction demonstrated a relevant fixture IPC
   loss mechanism after immediate disconnect. It does not reconstruct the original missing
   payload or establish a production IPC/availability cause. The repair requires a bounded
   matching parent ACK after measured work and finalization; production runtime is unchanged.
4. The first terminal helper test itself hung waiting only for close after forced disconnect.
   It was terminated and corrected to bounded exit observation. Receipt still requires the
   separate ACK exchange. All 17 manual terminal/analyzer tests then passed.

No RPC resend, timer relaxation, threshold change or production recovery was used. Earlier
engineer/reviewer evidence and detailed reproduction are in terminal-ipc.md and review reports.

## Private evidence and remaining gates

Permanent private root: `~/.local/state/kommutator-maintenance/dec02-storage-qa/`.

- `gate-h0lv4irh/`: initial ordered/packaging logs, six complete protocol-1 cells and the
  original inconclusive cell; low-load and original overload summaries.
- `terminal-gate-_x70blij/`: continuation ordered/packaging logs, 17-test manual result,
  fourteen protocol-2 cells and a manifest retaining original result hashes/revisions.
- Continuation `qualification-summary.json`: sanitized machine summary of all twenty
  accepted cells, five-pair comparison and the separate original inconclusive attempt.
- Continuation `p99-tail-inspection.json`: per-mode slowest-request observations.

All planned QA processes have completed. No production collection was enabled and no live
queue, database or service was changed. Production peak rate, burstiness and mix remain
unknown; enabling capture is a separate operator decision gated by measured matching load.
Synthetic qualification neither establishes a common historical storage/IPC cause nor closes
day-long message delivery, physical subnet deny, reboot, native-vendor or other-platform gates.
