# Isolated qualification runbook

These commands create disposable child hubs with synthetic SQLite databases on loopback;
they never connect to an existing service. Build the workspace first with the pinned
Node 26.13.0 / pnpm 12.18.0 toolchain. Create an existing private output directory outside
the checkout (mode 0700). Each invocation makes its own private child directory, database,
capture and result. Do not run cells alongside other qualification suites sharing the host.
No production capture is authorized by a passing synthetic cell.

Run all four useful-coverage cells, preserving the default 300-second duration:

```sh
node spikes/storage-phase-cell.mjs --output=/private/qualification --rate=1 --mix=mixed
node spikes/storage-phase-cell.mjs --output=/private/qualification --rate=1 --mix=transactional
node spikes/storage-phase-cell.mjs --output=/private/qualification --rate=2 --mix=mixed
node spikes/storage-phase-cell.mjs --output=/private/qualification --rate=2 --mix=transactional
```

The mixed cycle is new message send, same-key replay, read of the most recently completed
send, board CAS update, board read, inbox read. The all-transactional case is session
heartbeat. Setup adds hello, registration, membership and an initial self message; these
are counted separately and remain in the capture. The independent client offers fixed
1,000/500-ms arrival slots without response-triggered retries. Missed slots are recorded;
requests outstanding at shutdown are not silently counted as completed. The independent
401 probe uses a 100-ms timeout and 100-ms ticks, skipping a tick if its previous probe is
still outstanding. Ten 250-ms synchronous delays rotate through BEGIN/body/COMMIT at
10-second spacing after 60 seconds. The child reports actual injection intervals, not just
requested injections. Output includes offered/received counts, method mix, first-attempt
latencies, CPU/RSS, ring occupancy, export lag, dropped records, interval pairs and
post-recovery drain coverage. Birth verification uses Linux `/proc`; other platforms need
a separately qualified process-birth mechanism. All inputs and errors are synthetic.

Run overload cells separately at 5, 10 and 50 RPC/second for each mix, also 300 seconds.
Stalls begin only after both 60 seconds and observed saturation; cells that never saturate
are labelled unsaturated. These cells can only characterize bounded loss and unchanged
outcomes, never useful capture at those rates. Records are capped by the production
exporter, parent reports are bounded by the fixed rate/duration, and a parent watchdog
terminates a stuck test child after the requested window plus 30 seconds. That watchdog
is fixture cleanup, not a production shutdown policy.

For overhead, preserve five interleaved enabled/disabled pairs using the same rate/mix
and `--stalls=false`; pass `--enabled=false` for each control. Retain every first attempt.
`compareOverhead` in `spikes/storage-phase-analysis.mjs` checks five matched pairs, reports
median throughput loss/p95 increase and each p99/CPU/RSS pair, and labels threshold-crossing
noise inconclusive. The limits remain <=5% median throughput loss and <=10% p95 increase.
Short `--seconds` runs are smoke tests only; the result never marks production qualified.

The analyzer rejects mismatched capture/PID/birth joins. Separate wall-anchor segments
retain clock-jump and host-offset uncertainty; phase durations use one process's monotonic
clock only. A missing summary or missing intervals is incomplete evidence, including after
a process is killed. Even a complete overlapping interval does not identify a disk issuer.

Remaining gates: all declared sustained cells and paired overhead results, independent
review/QA and privacy/failure-isolation acceptance. Unknown production peak rate, burstiness
or mix prevents enablement. Day-long, subnet, reboot and native-vendor gates remain open.

## Evidence validation

A normal exit and successful RPC count alone do not qualify a cell. The independent
client validates new-send versus same-key replay responses, stable message IDs, served
read IDs and board CAS versions. Its expected message/replay/read sets and board count
are checked against final SQLite message/delivery rows, receipt states, contiguous
recipient sequences and board version history. The declared method cycle, offered and
received accounting, setup count and transaction count must agree. The exported capture
is parsed against its closed schema before analysis.

The child harness counts attempted/admitted phase records and full-ring losses at the
recorder boundary, samples exact ring occupancy there, counts discard on stop and tracks
actual concurrent sink calls, batch/record byte maxima and allocation bytes. Final
summary counters must reconcile with those independent measurements and the complete
set of exported sequence numbers. Metadata is generated at drain time and may appear
before older records still in the ring; adjacent JSONL sequence gaps are not loss.
Only the complete sequence set through the final summary supports the gap calculation.
Duplicate phase starts/ends, duplicate record sequences and impossible pair totals fail
validation instead of being clamped to 100% coverage. Unsaturated overload cells retain
that classification and do not invent saturation-triggered stalls.

Overhead comparison requires explicitly opposite enabled/control modes, successful
complete exits, matching observed method cycles, finite CPU/RSS/p50/p95/p99 measures,
and validated active, finalized, loss-accounted enabled captures. Missing evidence is
inconclusive. Conflicting adjacent wall anchors make the intervening segment unknown;
unbracketed tail intervals and intervals crossing an anchor boundary are also excluded
from asserted wall-clock correlation. Monotonic duration measurement remains separate.

## Achieved throughput denominator

`offeredRate` and `receivedRate` retain nominal-window completion accounting.
The overhead comparison instead uses `throughput = completed requests × 1000 /
(last observed completion − first observed offer)`, using milliseconds from the
independent client's monotonic clock. Each call retains offer/completion timestamps
and its elapsed duration. Analysis recomputes the elapsed window, throughput and
p50/p95/p99 from those calls, checks that all offers lie inside the declared paced
schedule, and rejects inconsistent summaries. A completion tail therefore reduces
measured throughput even when every offered request eventually succeeds.

This is achieved throughput for the specified offered load, not maximum storage or
server capacity. Fixed low-load pacing limits sensitivity to spare capacity, and an
incomplete run is inconclusive rather than a zero-overhead result. The <=5% median
throughput-loss and <=10% p95-increase thresholds and five matched pairs are unchanged;
the runbook's existing 300-second paired cells are unchanged. Qualification design §7
does not itself mandate that duration, but this implementation does not silently shorten
it. Long completion tails and forged denominators have explicit negative tests.

## Terminal report acknowledgement

Harness terminal protocol 2 adds a bounded report/ACK exchange after workload measurement,
domain close and diagnostic finalization. The child retains its IPC channel until the
parent receives the complete report and returns its exact random correlation token.
A successful send return/callback alone never establishes receipt. Child ACK and parent
report waits are independently capped at five seconds; the existing parent watchdog
remains fixture cleanup. Reports are capped at 4 MiB. Missing/wrong ACK, disconnect,
oversize or expiry cannot yield a complete successful run. These are qualification-only
timers; no hub, hook or daemon timer or runtime behavior changes.

Every new result records `harnessTerminalProtocol: 2` and its terminal status. Earlier
protocol-1 cells whose complete report and all gates were already verified can remain
separate evidence, subject to review of comparability. Never relabel the failed
`overload-10-mixed` attempt: it remains inconclusive despite successful RPCs and a capture
summary. Retain old and new source revisions/results separately. This change occurs
after measured calls, CPU/RSS sampling and exporter finalization and leaves the workload,
recording, injection schedule, metric calculation and acceptance thresholds unchanged.
