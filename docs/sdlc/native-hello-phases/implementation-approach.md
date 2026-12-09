# Bounded hello-phase diagnostic approach

This is a diagnostic-only investigation from N10 source `5014d21`, in a separate worktree.
The direct task is the implementation scope; no separate product requirements are inferred.
The original N10 candidate remains unchanged and qualification remains pending.

The retained hosted failure has an outer client whoami call lasting 107.853 ms, including
69.216 ms before hub dispatch, 0.638 ms within the traced conformance hub call and 37.999 ms
after its response. Client whoami tracing includes connection/hello; no whoami wire dispatch
is established. All original timestamps use the same in-process fixture monotonic clock: runHook is imported
and called directly, startDaemon runs in that process, and the conformance hub is synchronous.
The outer whoami is the hook client; the preceding daemon.status is the compatibility CLI
client. This is not real hook subprocess latency. The Git probe is a child operation observed
only through parent promise boundaries. The existing trace cannot attribute the two larger intervals to local work,
IPC scheduling or deadline delivery. Historical availability issues remain separate.

## Narrow observation seam

Add an optional in-process `helloObserver` callback in DaemonOptions, IPC options and
IpcClient options. No configuration/environment switch, logging, persistence, RPC field,
credential, grant or timeout behavior is added. A small standalone agentd `hello-observer` subpath exports static IPC phase names and an
exception-contained begin/end/failure helper, reusable without importing the full agentd
runtime into the CLI connection module.
The observer factory receives only a phase enum and optional numeric timeout budget; it
returns a completion callback. The test sink assigns its own local ordinal span ID and
monotonic timestamps. No request/session/PID IDs, params, results, paths, SQL or errors are
passed to observers. Callback exceptions never replace operation results/errors.

When no observer is supplied, helpers execute the existing call directly and allocate no
trace state. Synchronous sections stay synchronous; awaited operations remain awaited.
Opted-in callbacks add measurement overhead and test async wrappers add promise continuations,
so observed scheduling can differ; this perturbation must be disclosed. They must not perform
I/O or change scheduling deliberately. The test sink is bounded and any dropped, missing,
unknown or incomplete event invalidates positive coverage claims.

Static spans cover:

- Client socket connect; hello request wait (with actual remaining timeout budget), timeout
  firing, and a validated hello reply event after decoding. The event is not a measurement
  of decoding duration. These distinguish a matched reply from timer observation.
- Server hello dispatch, hello result ready and reply encode/write submission. Submission
  remains explicitly different from client receipt or successful binding.
- Daemon hello dispatch, process-birth probe, project lookup, local registration transaction
  and hello flush. Residual time includes uninstrumented queue/owner/retirement work.
- Post-hub registration result parse and local settlement transaction, including transaction
  begin, body and commit observations. Instrument existing boundaries; do not refactor
  registration/flush authority or skip checks.

The actual bundled Projects/Registry exports, injected processStart, core.request/flush and
protocol registration-result parser can be wrapped in tests. Registry.transaction callback
entry/exit separates BEGIN, body and COMMIT without editing production Registry/Core.
Registration queue wait remains part of the residual daemon-hello interval; no private
method patch or broad core refactor is introduced. Observer tokens never participate in
ownership, replay or persistence.

## Fixture and evidence

The activity-cwd fixture imports bundled agentd. Pass the observer through its real daemon
options and inject the CLI observer through a test-only IpcClient constructor mock; wrapping
an unbundled source Projects class would miss the actual running code. Preserve the original
RPC trace. Both collectors receive the same monotonic clock and explicit origin in this
fixture, so their relative `at_ms` values can be correlated. Existing standalone callers
retain their construction-time origin. Never correlate offsets from separate processes.
Add a separate bounded phase snapshot to failure reporting before cleanup.

Successful SessionStart setup must assert exact expected begin/end counts for the known
CLI status hello and hook hello, and the single cold registration/settlement. Missing
instrumentation must fail this coverage assertion, not silently appear as a fast phase.
No phase timeout is relaxed. A failed operation may legitimately leave spans incomplete;
the report states that rather than converting it into a performance conclusion.

Deterministic tests use an injected clock and controlled promises to verify ordering,
duration/budget projection, truncation, redaction, observer failure containment and exact
coverage. Negative controls remove one phase, omit a terminal edge, disconnect the observer
or exceed capacity and require coverage failure. Instrumentation integration tests must
exercise built agentd plus source CLI with the actual injected callback, so a stale/missing
bundle observer cannot pass.

## Gates and execution limit

Build/typecheck and targeted deterministic diagnostic tests precede independent code review.
Do not run the instrumented activity-cwd reproducer or a full suite that includes it until
the parent reviews this diagnostic code and authorizes the one bounded reproducer. There
are no automatic retries, timer increases, relaxed assertions, service actions or pushes.
Keep original failure logs and diagnostic run evidence in the permanent maintenance state
directory. A passing diagnostic run proves instrumentation coverage, not the cause of an
earlier failure or N10 qualification.
