# Native memory diagnostics — review round 1

Decision: changes required before hosted execution.

Independent review found a major false-green path: the original runner checked only the
foundation suite's top-level exit. Existing child fixtures pipe stderr without consuming it;
a child can announce readiness and subsequently abort under ASan, while the test process
still exits zero. The initial gate could therefore miss a real native memory failure.

External review returned `approve` with no findings in the retained private
`native-memory-external-review.log`. That verdict did not negate the independently verified
failure path. No target execution or qualification was performed on the initial candidate.

## Applied response

- Every instrumented stage now receives its own absolute ASan `log_path`, inherited by
  descendants. Reports are independent of the ordinary suite's stdout/stderr handling.
- Collection is bounded to 64 files, 1 MiB/file and 8 MiB/stage. Unexpected entries, growing
  reads, report/output overflow and timeout fail closed. Periodic checks terminate the
  stage on observed overflow; no hard filesystem quota is claimed.
- Any report from empty Node, real-addon load/close or the actual suite rejects that stage,
  regardless of top-level exit status. Expected fault-control reports remain separate.
- A real test-addon child announces ready, faults under ASan, and its parent deliberately
  ignores the child's failing status and exits zero. Qualification requires both the
  expected child diagnostic/nonzero termination and rejection by the normal report gate.
- Production source, existing fixture assertions, normal build and normal CI are unchanged.

## Validation and retained failure

The first new runner-test attempt was 6/7: the synthetic child script contained an incorrectly
escaped newline and wrote no report. Fixed JavaScript string serialization; no assertion was
removed. Final local controls are 7/7, including zero-exit parent rejection, count/size/name
bounds, overflow and timeout. Runner syntax checks passed.

Actual Linux-only positive control reused the compiled instrumented test-addon: the child
announced ready, exited by SIGABRT and wrote one expected heap-buffer-overflow WRITE report;
the parent exited 0, and the ordinary report gate rejected it. Private evidence:
`/tmp/kom-memory-child-control-GBEUfe/result.json`. This is mechanism evidence, not native
Windows/macOS qualification. No remote workflow or production action was launched.

Status: source frozen for independent round 2 review before push or hosted execution.
