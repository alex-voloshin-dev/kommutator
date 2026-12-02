// Offline interpretation of bounded synthetic evidence. Unknown never means healthy.
const natural = value => Number.isSafeInteger(value) && value >= 0;
const finite = value => Number.isFinite(value) && value >= 0;
const sameCounts = (a, b) => a && b && JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
export function joinLifetime(header, observed) {
  if (!header || !observed || header.pid !== observed.pid || !observed.birth || observed.birth !== observed.verifiedBirth || header.capture !== observed.capture) return undefined;
  return { pid: header.pid, birth: observed.birth, capture: header.capture };
}

/** Each anchor owns a segment. Conflicting following anchors make the intervening time unknown. */
export function wallSegments(records, offset = { ms: 0, uncertainty: 0 }) {
  if (!Number.isFinite(offset.ms) || !finite(offset.uncertainty)) return [];
  const segments = records.filter(record => record.kind === "header" || record.kind === "anchor").map(anchor => ({
    from_us: anchor.mono_before_us, until_us: anchor.mono_after_us,
    earliest_offset_ms: anchor.wall_ms + offset.ms - anchor.mono_after_us / 1000 - offset.uncertainty,
    latest_offset_ms: anchor.wall_ms + offset.ms - anchor.mono_before_us / 1000 + offset.uncertainty,
  })).sort((a, b) => a.from_us - b.from_us);
  return segments.map((segment, index) => {
    const next = segments[index + 1];
    // Date.now has millisecond resolution in addition to the explicit sample bracket.
    const ambiguous = Boolean(next && (next.earliest_offset_ms > segment.latest_offset_ms + 1 || segment.earliest_offset_ms > next.latest_offset_ms + 1));
    return { ...segment, end_us: next?.from_us ?? null, ambiguous };
  });
}

/** Achieved completion rate for the offered workload; this is not storage capacity. */
export function completionMetrics(calls) {
  if (!Array.isArray(calls) || calls.length === 0) return undefined;
  if (calls.some(call => !finite(call.offered_mono_ms) || !finite(call.completed_mono_ms) || call.completed_mono_ms < call.offered_mono_ms || !finite(call.elapsed_ms) || Math.abs(call.elapsed_ms - (call.completed_mono_ms - call.offered_mono_ms)) > 1e-6)) return undefined;
  const first_offer_mono_ms = Math.min(...calls.map(call => call.offered_mono_ms));
  const last_completion_mono_ms = Math.max(...calls.map(call => call.completed_mono_ms));
  const completion_elapsed_ms = last_completion_mono_ms - first_offer_mono_ms;
  if (completion_elapsed_ms <= 0) return undefined;
  const latencies = calls.map(call => call.elapsed_ms).sort((a, b) => a - b);
  const percentile = q => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * q))];
  return { measurement: { first_offer_mono_ms, last_completion_mono_ms, completion_elapsed_ms }, throughput: calls.length * 1000 / completion_elapsed_ms, latency: { p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) } };
}

function requestAccounting(report) {
  const calls = report.calls;
  if (!Array.isArray(calls) || !natural(report.offered) || report.offered === 0 || report.offered !== report.received || report.received !== calls.length || report.failures !== 0 || report.missed !== 0 || report.exit?.code !== 0 || report.exit?.signal !== null || report.timedOut !== false) return false;
  if (!natural(report.seconds) || ![1, 2, 5, 10, 50].includes(report.rate) || report.offered !== report.seconds * report.rate) return false;
  const cycle = report.mix === "mixed" ? ["message.send", "message.send", "message.read", "board.put", "board.get", "inbox.list"] : report.mix === "transactional" ? ["session.heartbeat"] : [];
  if (cycle.length === 0 || calls.some((call, index) => call.method !== cycle[index % cycle.length])) return false;
  const metrics = completionMetrics(calls);
  if (!metrics || !finite(report.schedule?.start_mono_ms) || !finite(report.schedule?.end_mono_ms) || Math.abs(report.schedule.end_mono_ms - report.schedule.start_mono_ms - report.seconds * 1000) > 1e-6 || calls.some(call => call.offered_mono_ms < report.schedule.start_mono_ms || call.offered_mono_ms >= report.schedule.end_mono_ms)) return false;
  if (!sameCounts(metrics.measurement, report.measurement) || !sameCounts(metrics.latency, report.latency) || metrics.throughput !== report.throughput) return false;
  const counts = {};
  for (const call of calls) {
    if (typeof call.method !== "string" || call.ok !== true || call.validated !== true || !finite(call.elapsed_ms)) return false;
    counts[call.method] = (counts[call.method] ?? 0) + 1;
  }
  return Boolean(sameCounts(counts, report.perMethod));
}

export function validateDomain(report) {
  const expected = report.domainExpected, actual = report.closed;
  if (!requestAccounting(report) || !expected || !actual || expected.responseViolations !== 0 || !natural(expected.replayRequests)) return false;
  if (report.setupCalls !== 4 || actual.commits !== 3 + ["message.send", "message.read", "board.put", "session.heartbeat"].reduce((sum, key) => sum + (report.perMethod[key] ?? 0), 0)) return false;
  const sends = report.perMethod["message.send"] ?? 0;
  const newMessages = Math.ceil(sends / 2);
  if (expected.messages !== 1 + newMessages || expected.deliveries !== expected.messages || expected.board_versions !== (report.perMethod["board.put"] ?? 0) || expected.next_seq !== expected.messages + 1 || expected.replayRequests !== Math.floor(sends / 2)) return false;
  if (!natural(expected.receipts) || expected.receipts > (report.perMethod["message.read"] ?? 0) || expected.receipts > expected.messages) return false;
  if (!Array.isArray(expected.messageKeys) || expected.messageKeys.length !== expected.messages || new Set(expected.messageKeys.map(pair => pair[0])).size !== expected.messages || new Set(expected.messageKeys.map(pair => pair[1])).size !== expected.messages || !Array.isArray(expected.readIds) || new Set(expected.readIds).size !== expected.receipts) return false;
  const keys = new Map(expected.messageKeys), readIds = new Set(expected.readIds);
  if ([...readIds].some(id => ![...keys.values()].includes(id)) || !Array.isArray(actual.domainRows) || actual.domainRows.length !== expected.messages) return false;
  if (new Set(actual.domainRows.map(row => row.idempotency_key)).size !== expected.messages || actual.domainRows.some((row, index) => keys.get(row.idempotency_key) !== row.id || row.seq !== index + 1 || row.state !== (readIds.has(row.id) ? "read" : "unread"))) return false;
  if (!Array.isArray(actual.boardVersions) || actual.boardVersions.length !== expected.board_versions || actual.boardVersions.some((row, index) => row.version !== index + 1)) return false;
  return ["messages", "deliveries", "board_versions"].every(key => actual.rows?.[key] === expected[key])
    && actual.receipts === expected.receipts && Array.isArray(actual.sequences) && actual.sequences.length === 1 && actual.sequences[0]?.next_seq === expected.next_seq;
}

export function analyzeCell(report, records) {
  const header = records.find(record => record.kind === "header");
  const lifetime = joinLifetime(header, report.lifetime);
  const domainValid = validateDomain(report);
  if (report.enabled === false) return { verdict: domainValid ? "control" : "inconclusive", domainValid, lifetimeVerified: false };
  if (report.enabled !== true || !lifetime) return { verdict: "inconclusive", reason: "ambiguous-lifetime", domainValid };
  const open = new Map(), starts = new Set(), ends = new Set(), sequences = new Set();
  const pairs = [], counts = { dispatch: 0, begin: 0, body: 0, commit: 0 };
  let invalid = records.filter(record => record.kind === "header").length !== 1 || header.seq !== 0 || report.records !== records.length;
  for (const record of records) {
    if (!natural(record.seq) || sequences.has(record.seq) || record.capture !== header.capture) invalid = true;
    sequences.add(record.seq);
    if (record.kind !== "phase" || !(record.phase in counts)) continue;
    const key = `${record.dispatch}/${record.tx}/${record.phase}`;
    if (record.edge === "enter") {
      if (starts.has(key)) invalid = true;
      starts.add(key); open.set(key, record);
    } else if (record.edge === "finally" || record.edge === "exit") {
      if (ends.has(key)) invalid = true;
      ends.add(key);
      const start = open.get(key);
      if (start) {
        if (record.mono_us < start.mono_us) invalid = true;
        else if (record.edge === "finally" || record.outcome === "ok") {
          pairs.push({ phase: record.phase, start: start.mono_us, end: record.mono_us, seq: record.seq }); counts[record.phase]++;
        }
      }
      open.delete(key);
    }
  }
  const denominators = { dispatch: report.received + report.setupCalls, begin: report.closed?.commits, body: report.closed?.commits, commit: report.closed?.commits };
  const coverage = Object.fromEntries(Object.keys(counts).map(phase => {
    if (!natural(denominators[phase]) || denominators[phase] === 0 || counts[phase] > denominators[phase]) { invalid = true; return [phase, null]; }
    return [phase, counts[phase] / denominators[phase]];
  }));
  const stalls = (report.closed?.stallWindows ?? []).map(stall => {
    const pair = pairs.find(pair => pair.phase === stall.phase && pair.start <= stall.start_mono_us && pair.end >= stall.mono_us);
    const successfulTicks = (report.closed?.drains ?? []).filter(drain => drain.mono_us >= stall.mono_us);
    return { index: stall.index, phase: stall.phase, paired: Boolean(pair), withinTwoDrains: Boolean(pair && successfulTicks.slice(0, 2).some(drain => drain.seqs.includes(pair.seq))) };
  });
  const segments = wallSegments(records);
  const timeoutCorrelations = stalls.map(stall => {
    const injected = report.closed.stallWindows.find(window => window.index === stall.index);
    const segment = segments.findLast(segment => segment.from_us <= injected.start_mono_us);
    if (!segment || segment.ambiguous || segment.end_us === null || injected.mono_us >= segment.end_us) return { index: stall.index, overlap: "unknown" };
    const earliest = injected.start_mono_us / 1000 + segment.earliest_offset_ms;
    const latest = injected.mono_us / 1000 + segment.latest_offset_ms;
    return { index: stall.index, overlap: (report.probes ?? []).some(probe => probe.status === "timeout" && probe.wall_ms <= latest && probe.wall_ms + probe.elapsed_ms >= earliest) ? "correlated-timeout" : "none-observed", uncertainty_ms: segment.latest_offset_ms - segment.earliest_offset_ms };
  });
  const summaries = records.filter(record => record.kind === "summary"), summary = summaries[0];
  const evidence = report.closed?.evidence;
  const exportedPhases = records.filter(record => record.kind === "phase").length;
  // Output is not sequence-sorted: metadata can precede older ring records. Count gaps
  // only across the complete terminal sequence set, never between adjacent lines.
  const missingSequences = summary && natural(summary.seq) ? summary.seq + 1 - sequences.size : null;
  const lossValid = Boolean(summary && summaries.length === 1 && evidence &&
    ["phaseAttempts", "admitted", "full", "discarded"].every(key => natural(evidence[key])) &&
    evidence.phaseAttempts === evidence.admitted + evidence.full && evidence.admitted === exportedPhases + evidence.discarded &&
    summary.full === evidence.full && summary.budget === evidence.discarded &&
    ["depth", "export", "oversize", "faults"].every(key => summary[key] === 0) &&
    ["full", "depth", "budget", "export", "oversize", "faults"].every(key => summary[key] === report.closed.counters?.[key]) &&
    missingSequences === summary.full + summary.budget && [...sequences].every(seq => seq <= summary.seq));
  const bounded = Boolean(evidence && finite(report.exportedBytes) && report.exportedBytes > 0 && report.exportedBytes <= 8 * 1024 * 1024 && natural(report.closed?.occupancy) && report.closed.occupancy <= 1024 && evidence.pendingIO === 0 && evidence.peakPendingIO === 1 && evidence.allocationBytes > 0 && evidence.allocationBytes <= 128 * 1024 && evidence.maxBatchBytes > 0 && evidence.maxBatchBytes <= 32768 && evidence.maxBatchRecords > 0 && evidence.maxBatchRecords <= 64 && evidence.maxRecordBytes > 0 && evidence.maxRecordBytes <= 512);
  const complete = Boolean(summary?.reason === "shutdown" && report.captureValidated === true && evidence?.captureActivated === true && domainValid && lossValid && !invalid);
  const saturation = (summary?.full ?? evidence?.full ?? 0) > 0 ? "saturated" : "unsaturated";
  const stallScheduleValid = report.stalls === true && stalls.length === 10 && new Set(stalls.map(stall => stall.index)).size === 10 && !report.closed?.unresolvedStall;
  const sufficient = Object.values(coverage).every(value => value !== null && value >= .95) && stallScheduleValid && stalls.every(stall => stall.paired && stall.withinTwoDrains);
  const overloadSchedule = report.stalls === true && (saturation === "unsaturated" ? stalls.length === 0 : stallScheduleValid);
  return { verdict: !report.qualificationWindow ? "smoke-only" : report.rate > 2 ? (complete && bounded && overloadSchedule ? "overload-safety-only" : "inconclusive") : complete && bounded && sufficient ? "low-load-cell-pass" : "inconclusive", lifetimeVerified: true, domainValid, lossValid, invalidEvidence: invalid, coverage, stalls, timeoutCorrelations, complete, bounded, saturation, incompleteTail: !summary, openIntervals: open.size, productionQualified: false };
}

export function compareOverhead(pairs) {
  if (pairs.length !== 5) return { verdict: "inconclusive", reason: "requires-five-pairs" };
  const valid = cell => cell && cell.node === "v26.13.0" && cell.seconds === 300 && cell.stalls === false && requestAccounting(cell) && validateDomain(cell)
    && Number.isFinite(cell.throughput) && cell.throughput > 0 && cell.throughput === completionMetrics(cell.calls)?.throughput
    && ["p50", "p95", "p99"].every(key => Number.isFinite(cell.latency?.[key]) && cell.latency[key] > 0)
    && finite(cell.closed?.cpu?.user) && finite(cell.closed?.cpu?.system) && Number.isFinite(cell.closed?.rss) && cell.closed.rss > 0;
  if (pairs.some(({ enabled, disabled }) => !valid(enabled) || !valid(disabled) || enabled.enabled !== true || disabled.enabled !== false || enabled.captureValidated !== true || enabled.closed?.evidence?.captureActivated !== true || enabled.analysis?.complete !== true || enabled.analysis?.bounded !== true || enabled.analysis?.lossValid !== true || enabled.analysis?.invalidEvidence !== false || enabled.rate !== disabled.rate || enabled.mix !== disabled.mix || !sameCounts(enabled.perMethod, disabled.perMethod))) return { verdict: "inconclusive", reason: "unmatched-or-incomplete-cells" };
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const losses = pairs.map(({ enabled, disabled }) => (disabled.throughput - enabled.throughput) / disabled.throughput);
  const latencies = pairs.map(({ enabled, disabled }) => enabled.latency.p95 / disabled.latency.p95 - 1);
  const throughputLoss = median(losses), p95Increase = median(latencies);
  const unstable = (Math.min(...losses) <= .05 && Math.max(...losses) > .05) || (Math.min(...latencies) <= .10 && Math.max(...latencies) > .10);
  return { verdict: unstable ? "inconclusive" : throughputLoss <= .05 && p95Increase <= .10 ? "overhead-pass" : "overhead-fail", medianThroughputLoss: throughputLoss, medianP95Increase: p95Increase, perPair: pairs.map(({ enabled, disabled }, index) => ({ throughputLoss: losses[index], p95Increase: latencies[index], enabledP99: enabled.latency.p99, disabledP99: disabled.latency.p99, enabledCPU: enabled.closed.cpu, disabledCPU: disabled.closed.cpu, enabledRSS: enabled.closed.rss, disabledRSS: disabled.closed.rss })), productionQualified: false };
}
