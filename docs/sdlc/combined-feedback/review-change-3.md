# Combined feedback review

The implementation covers #9, #19, #87, #88 and a report of Claude PostToolUse
previews appearing in a nested tool result. The Claude boundary uses the
[documented agent_id field](https://code.claude.com/docs/en/hooks#common-input-fields).
Synthetic nested events must leave the delivery unread until the root poll.

The initial disk run caught an extra SessionEnd regression when daemon.runtime
replaced full status, missing interrupted-stdin diagnostics and a missing queued
status field. SessionEnd now retains daemon.status, the initial attempted marker
is restored and queued responses carry status. The same run observed cold
SessionStart commit spans of 25.4 and 81.1 ms within a single 90 ms hello.
Another settlement alone took 120.8 ms. Splitting durable admission and hub
settlement across hello and whoami reduces that risk but cannot bound fsync.
No timeout, SQLite durability setting or replay key was changed.

Internal review required exact SQLite key checks including malformed UTF-16,
a request-phase-only compatibility fallback and handling Node transport errors
including ECONNRESET and EPIPE. Follow-up review approved these changes. The
write callback and socket error handler both check the current socket. QA
covered nested lifecycle hooks, runtime fallback and unknown operation recovery.
The advisory external review was not retried after the earlier transfer denial.

Subsequent disk runs exposed a CLI outbox fixture timeout and hub diagnostic
header deadlines. A Claude generation test also ran during the transport error
change and passed in isolation after the fix. There is no exact live phase
trace for the original #87 report. Treat the changes as bounded recovery.

A later run with temporary storage on tmpfs recorded ECONNRESET during the
first daemon.status hello. Code inspection found that a newly bound listener
could destroy an early connection before core construction. The listener now
defers dispatch until initialization completes. Tests exercise success,
idempotent activation and shutdown with a queued hello. This fixes that
specific race without attributing every historical reset to it.

Review of the startup change found no blocker. Frozen install, build,
typecheck and all 1,166 workspace tests passed with TMPDIR on tmpfs.
Both package digests match the generated marketplace pins. Gitleaks found
no matches in the baseline history. The two exported manifest matches are
independently verified SHA-256 digests for the path-key license.

The first packaging rerun missed a Codex Stop preview under contention,
with empty stdout and a fixture socket reset. Hook polling now imports a
narrow headers entrypoint. Independent review confirmed that the same field
definitions, packing and receipt rules are used. A built process test rejects
the full RPC schema graph while requiring a displayed header and exact ack.
