import { test } from "node:test";
import assert from "node:assert/strict";
import { joinLifetime, wallSegments, compareOverhead, analyzeCell, completionMetrics } from "./storage-phase-analysis.mjs";

function fixture({ rate = 5, seconds = 300, enabled = true, stalls = true } = {}) {
  const capture = "a".repeat(32), offered = rate * seconds;
  let seq = 0;
  const records = [];
  const emit = record => { records.push({ v: 1, capture, seq: seq++, ...record }); };
  emit({ kind: "header", pid: 1, mono_before_us: 0, mono_after_us: 1000, wall_ms: 10000 });
  for (let dispatch = 1; dispatch <= offered + 4; dispatch++) {
    emit({ kind: "phase", dispatch, tx: 0, phase: "dispatch", edge: "enter", mono_us: dispatch * 1000 });
    emit({ kind: "phase", dispatch, tx: 0, phase: "dispatch", edge: "finally", mono_us: dispatch * 1000 + 10, terminal: "reply" });
    if (dispatch > 1) for (const phase of ["begin", "body", "commit"]) {
      emit({ kind: "phase", dispatch, tx: dispatch - 1, phase, edge: "enter", mono_us: dispatch * 1000 + 2 });
      emit({ kind: "phase", dispatch, tx: dispatch - 1, phase, edge: "exit", mono_us: dispatch * 1000 + 8, outcome: "ok" });
    }
  }
  const phaseAttempts = records.length - 1;
  const counters = { full: 0, depth: 0, budget: 0, export: 0, oversize: 0, faults: 0 };
  emit({ kind: "summary", reason: "shutdown", ...counters });
  const report = { enabled, node: "v26.13.0", stalls, seconds, rate, mix: "transactional", qualificationWindow: seconds === 300, offered, received: offered, missed: 0, failures: 0, setupCalls: 4, throughput: offered / seconds,
    lifetime: { pid: 1, birth: "birth", verifiedBirth: "birth", capture }, exit: { code: 0, signal: null }, timedOut: false,
    calls: Array.from({ length: offered }, (_, index) => ({ method: "session.heartbeat", ok: true, validated: true, offered_mono_ms: index * 1000 / rate, completed_mono_ms: index * 1000 / rate + 1, elapsed_ms: 1 })), perMethod: { "session.heartbeat": offered },
    domainExpected: { messages: 1, deliveries: 1, board_versions: 0, receipts: 0, next_seq: 2, replayRequests: 0, responseViolations: 0, messageKeys: [["fixture-replay", "message-1"]], readIds: [] },
    closed: { cpu: { user: 100, system: 100 }, rss: 1_000_000, commits: offered + 3, rows: { messages: 1, deliveries: 1, board_versions: 0 }, domainRows: [{ id: "message-1", idempotency_key: "fixture-replay", seq: 1, state: "unread" }], boardVersions: [], receipts: 0, sequences: [{ next_seq: 2 }], counters, occupancy: 20, stallWindows: [], drains: [], unresolvedStall: false,
      evidence: { phaseAttempts, admitted: phaseAttempts, full: 0, discarded: 0, pendingIO: 0, peakPendingIO: 1, allocationBytes: 73728, maxBatchBytes: 1000, maxBatchRecords: 64, maxRecordBytes: 250, captureActivated: enabled } },
    latency: { p50: 1, p95: 1, p99: 2 }, exportedBytes: 1000, records: records.length, captureValidated: enabled };
  report.schedule = { start_mono_ms: 0, end_mono_ms: seconds * 1000 };
  Object.assign(report, completionMetrics(report.calls));
  report.analysis = analyzeCell(report, records);
  return { report, records };
}
function retime(report, latency) {
  for (const call of report.calls) { call.completed_mono_ms = call.offered_mono_ms + latency; call.elapsed_ms = call.completed_mono_ms - call.offered_mono_ms; }
  Object.assign(report, completionMetrics(report.calls));
}
function pairs() {
  return Array.from({ length: 5 }, () => {
    const enabled = fixture({ rate: 2, stalls: false }).report;
    const disabled = fixture({ rate: 2, stalls: false, enabled: false }).report;
    retime(enabled, 1.05);
    return { enabled, disabled };
  });
}

test("PID reuse and capture mismatch cannot join a lifetime", () => {
  const header = { pid: 10, capture: "capture" };
  assert.equal(joinLifetime(header, { pid: 10, birth: "first", verifiedBirth: "second", capture: "capture" }), undefined);
  assert.equal(joinLifetime(header, { pid: 10, birth: "first", verifiedBirth: "first", capture: "other" }), undefined);
});
test("conflicting adjacent wall anchors make their whole intervening segment unknown", () => {
  const records = [{ kind: "header", mono_before_us: 1000, mono_after_us: 2000, wall_ms: 10000 }, { kind: "anchor", mono_before_us: 61001000, mono_after_us: 61002000, wall_ms: 5000 }];
  const segments = wallSegments(records, { ms: 100, uncertainty: 50 });
  assert.equal(segments[0].ambiguous, true);
  assert.equal(segments[0].end_us, 61001000);
  assert.equal(segments[1].ambiguous, false);
  assert.deepEqual(wallSegments(records, { ms: 0, uncertainty: -1 }), []);
});
test("analyzer does not assert stall/probe correlation across a newly discovered clock jump", () => {
  const { report, records } = fixture();
  report.closed.stallWindows = [{ index: 0, phase: "begin", start_mono_us: 1_000_000, mono_us: 1_250_000 }];
  report.probes = [{ status: "timeout", wall_ms: 11000, elapsed_ms: 100 }];
  assert.equal(analyzeCell(report, records).timeoutCorrelations[0].overlap, "unknown");
  records.push({ kind: "anchor", capture: records[0].capture, seq: records.length, mono_before_us: 2_000_000, mono_after_us: 2_001_000, wall_ms: 12000 });
  assert.equal(analyzeCell(report, records).timeoutCorrelations[0].overlap, "correlated-timeout");
  records.at(-1).wall_ms = 9000;
  assert.equal(analyzeCell(report, records).timeoutCorrelations[0].overlap, "unknown");
});
test("overload pass requires domain validation, loss accounting, and resource bounds", () => {
  const { report, records } = fixture();
  assert.equal(analyzeCell(report, records).verdict, "overload-safety-only");
  assert.equal(analyzeCell(report, records).saturation, "unsaturated");
  for (const mutate of [
    r => { r.closed.rows.messages++; }, r => { r.closed.receipts++; }, r => { r.closed.sequences[0].next_seq++; },
    r => { r.closed.domainRows[0].id = "wrong-message"; }, r => { r.closed.domainRows[0].state = "read"; },
    r => { r.domainExpected.replayRequests++; }, r => { r.domainExpected.responseViolations++; },
    r => { r.calls[0].validated = false; }, r => { r.closed.evidence.peakPendingIO = 2; },
    r => { delete r.closed.evidence; }, r => { r.closed.evidence.admitted++; },
    r => { r.closed.counters.full++; }, r => { r.closed.commits--; }, r => { r.offered++; },
  ]) {
    const changed = structuredClone(report); mutate(changed);
    assert.equal(analyzeCell(changed, records).verdict, "inconclusive");
  }
});
test("duplicate phase pairs and impossible totals cannot be hidden by a coverage clamp", () => {
  const { report, records } = fixture();
  const duplicate = [...records, { ...records[1], seq: records.length }, { ...records[2], seq: records.length + 1 }];
  const result = analyzeCell({ ...report, records: duplicate.length }, duplicate);
  assert.equal(result.invalidEvidence, true);
  assert.equal(result.verdict, "inconclusive");
  const changed = structuredClone(report); changed.setupCalls = 0;
  assert.equal(analyzeCell(changed, records).coverage.dispatch, null);
});
test("metadata interleaving is not loss; complete final sequence set is authoritative", () => {
  const { report, records } = fixture();
  const reordered = [records[0], records.at(-1), ...records.slice(1, -1)];
  assert.equal(analyzeCell(report, reordered).lossValid, true);
  assert.equal(analyzeCell(report, records.slice(0, -1)).incompleteTail, true);
  assert.equal(analyzeCell(report, records.slice(0, -1)).verdict, "inconclusive");
});
test("five completed opposite-mode runs can pass overhead; threshold-crossing noise cannot", () => {
  assert.equal(compareOverhead([]).verdict, "inconclusive");
  const data = pairs();
  assert.equal(compareOverhead(data).verdict, "overhead-pass");
  retime(data[0].enabled, 1.2);
  assert.equal(compareOverhead(data).verdict, "inconclusive");
});
test("overhead rejects wrong modes, exits, accounting, inactive captures, invalid metrics and actual mix", () => {
  for (const mutate of [
    p => { p.enabled.enabled = false; }, p => { p.disabled.enabled = true; },
    p => { p.enabled.exit.code = 1; }, p => { p.disabled.received--; },
    p => { p.enabled.captureValidated = false; }, p => { p.enabled.closed.evidence.captureActivated = false; },
    p => { p.enabled.analysis.complete = false; }, p => { p.enabled.analysis.lossValid = false; },
    p => { p.enabled.closed.cpu.user = NaN; }, p => { p.disabled.closed.rss = undefined; },
    p => { p.enabled.latency.p99 = Infinity; }, p => { p.disabled.perMethod["session.heartbeat"]--; },
    p => { p.disabled.calls[0].method = "message.send"; }, p => { p.enabled.closed.rows.messages++; },
  ]) {
    const data = pairs(); mutate(data[0]);
    assert.equal(compareOverhead(data).verdict, "inconclusive");
  }
});

test("achieved throughput uses actual completion elapsed and detects a long completion tail", () => {
  const data = pairs();
  for (const { enabled } of data) {
    const last = enabled.calls.at(-1);
    last.completed_mono_ms += 20_000;
    last.elapsed_ms = last.completed_mono_ms - last.offered_mono_ms;
    Object.assign(enabled, completionMetrics(enabled.calls));
  }
  const result = compareOverhead(data);
  assert.equal(result.verdict, "overhead-fail");
  assert.ok(result.medianThroughputLoss > .05);
  assert.ok(result.medianP95Increase < .1);
});
test("forged completion rate, durations, timestamps, schedule or percentiles are inconclusive", () => {
  for (const mutate of [
    p => { p.enabled.throughput = p.enabled.received / p.enabled.seconds; },
    p => { p.enabled.measurement.completion_elapsed_ms++; },
    p => { p.enabled.calls[0].completed_mono_ms = -1; },
    p => { p.enabled.calls[0].elapsed_ms++; },
    p => { p.enabled.schedule.end_mono_ms++; },
    p => { p.enabled.calls[0].offered_mono_ms = -1; },
    p => { p.enabled.latency.p99++; },
  ]) {
    const data = pairs(); mutate(data[0]);
    assert.equal(compareOverhead(data).verdict, "inconclusive");
  }
});
