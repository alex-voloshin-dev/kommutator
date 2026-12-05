# Native platform foundation — first implementation increment

Status: implementation and review in progress. No production integration or native support claim.

The user authorized native Windows/macOS Claude CLI and Codex CLI, plus an explicitly
shared Windows Claude Desktop source. This increment implements the independent process
witness and lifetime-lease prerequisites from the reviewed native platform design in
[PR59](https://github.com/alex-voloshin-dev/kommutator/pull/59). Shared-source admission,
private IPC, complete profile filesystem services, launcher/packaging and vendor
integration are subsequent increments; this package alone cannot run a native daemon.

The direct implementation scope is a small standalone Node-API package, outside the
production pnpm workspace, with no new npm dependencies or production call sites. Use
only stable public Node-API. Keep opaque exact process birth separate from PID, report
inconclusive access as unknown, and never adopt a reused PID. Exclusive profile leases
must be OS-held, nonblocking and released by handle closure/crash; do not unlink and
replace the lock to recover contention. Both same-process and second-process attempts
must be covered. Other-user and unsafe-path checks must fail closed.

Development builds may require the platform compiler and verified pinned Node headers.
Consumer installations will require prebuilt reviewed artifacts; this increment is not
that distribution. Windows x64/macOS ARM64 are initial targets. Linux is a regression
control, not a substitute for either native target. Native CI and actual vendor sessions
are distinct evidence. No compiler or execution-policy workaround is installed on the
user's Windows host by this work.

Required verification: independent correctness/security and external review, focused native
behavior tests, ordered workspace build/typecheck/test, and per-platform hosted execution.
Preserve failed attempts with their exact phase and limitations. No production state,
queue, deployment timer, plugin configuration, release version or hub behavior changes.
