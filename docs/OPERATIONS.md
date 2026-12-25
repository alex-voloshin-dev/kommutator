# Local operations

For the Docker hub in WSL, LAN setup and WSL2/macOS client launch, start with
[the deployment runbook](WINDOWS_LAN_SETUP.md). This guide covers the client diagnostics.

Use Node 26.13.0 and pnpm 12.18.0. Build from the repository root with `pnpm -r build`.
The built executable is `packages/cli/dist/index.js`; expose it as `kom` on the PATH
inherited by the vendor process. Its `#!/usr/bin/env node` also requires Node on that PATH.
See the [local setup](QUICKSTART.md#1-start-the-hub-operator) for hub configuration and the
[Claude plugin](../plugins/claude-code/README.md) for the supported launch policy.

## Diagnose before changing settings

```bash
kom doctor --plugin-dir "$PWD/plugins/claude-code"
kom status
kom logs --lines 100
kom logs -f
```

Doctor inspects configuration and reachability without repairing settings or starting
the daemon. JSON output has `ok`, `complete`, and individual `checks` with a summary and
an optional remedy. A failed check sets `ok: false` and exit code 1. Warnings, unknown
checks and unconfigured integrations leave `ok: true` but `complete: false`; exit code 0
does not establish that every integration is ready. Treat its checks individually: missing configuration, unknown GUI runtime
environment and an unreachable service are different conditions. Inspecting a plugin
directory verifies its files; it does not prove that a particular Claude session loaded
the plugin. When a GUI launch differs from a terminal launch, verify both `kom` and Node
in the environment inherited by that GUI process, or use explicit executable paths.

Use `--timeout-ms 1500` to set the per-check deadline (50–10000 ms). By default, doctor
inspects Claude user/project settings and Codex user/project hook files. The options
`--claude-settings <file>` and `--codex-hooks <file>` each replace that vendor's default
file list for this inspection. A present socket proves only existence, not successful
native delivery. Codex M2 supports independent root sessions in hook mode; see [its setup guide](../plugins/codex/README.md). Structural hook checks do not prove that the vendor loaded them or that native wake works.

`kom status` reports daemon/hub health, outbox and local sessions. A queued send is already
stored: restore connectivity and allow replay; do not resend it. Historical errors do not
by themselves establish a current outage. Use their timestamps and current hub/queue state.
Blocked rows continue to degrade aggregate health until separately reconciled; a connected
hub does not resolve them. Use [exact-row inspection and operator-controlled disposition](#stop-reconciled-blocked-work-locally)
only after checking the retained outcome. Disposition stops local attempts; it does not
prove delivery or remove a hub message.
`kom logs` prints the latest 100 complete JSONL records; `--lines` accepts 0–10000. Its
initial read is capped at the last 4 MiB, so a large log can yield fewer requested lines.
An absent or empty log produces no records. `-f` waits for creation and follows append,
rotation and truncation, buffering partial records until the newline. An incomplete
record on a replaced/truncated file is discarded; a record over 64 KiB is an explicit
error. Only regular files are accepted; symlinks are rejected. Stop it with Ctrl-C.
Logs and status never require opening the SQLite files.

## Read topic boards

Select an exact live local session ID from `kom status` and a topic it already belongs to:

```bash
kom board get --session <hub-session-id> --topic kommutator-feedback --key decisions
kom board list --session <hub-session-id> --topic kommutator-feedback
```

Both return JSON `{ "entries": [...] }` with current bodies and version metadata, ordered
by key. A missing key or empty board returns an empty array. Membership is enforced by
the hub. These commands never infer identity, register, join topics, start a daemon or
mark messages read. An unavailable daemon/hub or unauthorized selection fails. After
upgrading an older client/daemon, restart the daemon to load board CLI support.
`kom board --help` lists the commands; `kom board revert` remains deferred.

## Select a future checkout project context

Existing Claude process/conversation owners keep their established project when Git discovery
recovers or the inferred origin changes. An explicit `KOM_PROJECT` or daemon project must
match on first registration and every refresh; remove or correct a stale value. Changed cwd
still requires a new owner. Existing Codex roots keep their project across process reload/resume.

To restore future access to a known legacy board namespace, supply the exact checkout path,
its current sanitized normalized origin and the intended project key from your own evidence:

```sh
kom project-context select --cwd /absolute/checkout --remote github.com/owner/repo --project legacy-key
kom project-context select --cwd /absolute/checkout --remote github.com/owner/repo --project legacy-key --apply --expect-revision <preview-revision>
```

The first command previews the prior selection, selected namespace and full-record revision.
The second revalidates Git and compares that exact entry under an exclusive local writer lock.
No hub call, service restart, current membership change or board migration occurs. The private
`project-contexts.json` beside config is bounded and loaded at compatible daemon startup;
old daemons ignore it. Restart the daemon ordinarily, then create a new Claude OS owner or
new conversation under the existing generation fences, or a new independent Codex root.
Returning to an established Claude conversation retains its context; merely reloading/resuming
an existing Codex root cannot activate a new selection. A new owner may receive a new handle.

Only the exact absolute cwd matches; symlink aliases, nested directories and sibling worktrees
need their own deliberate selection. New selected owners fail closed if fresh origin evidence
is absent or different. Existing owners stay pinned. Legacy and canonical board histories,
authors and CAS versions remain independent; neither namespace is merged or rewritten.

To remove a future selection, even after a checkout was deleted or moved:

```sh
kom project-context remove --cwd /absolute/checkout
kom project-context remove --cwd /absolute/checkout --apply --expect-revision <preview-revision>
```

A revision conflict requires a new preview. A retained `project-contexts.json.lock` is never
automatically reclaimed: inspect the owning operation and file explicitly before recovery.
Malformed, symlinked, nonprivate or unreadable existing configuration stops daemon startup;
correct the private file rather than silently falling back to another project.

## Dashboard

Open the configured hub URL and authenticate with any username and the hub key as password.
The dashboard is read-only. Its overview summarizes current sessions, represented hosts,
topics and the recent delivery window. Session cards show names, roles, hosts, projects
and status; technical identity and wake details are expandable. Ended sessions are hidden
by default; Include ended reveals the latest 100. Search by name, handle, role, host,
project or status and filter by state/wake. Selecting gone also enables ended history.

Topics show actual current/total subscriber counts. Expand one to see subscribed sessions;
include ended subscribers when needed. Counts include older ended members even when their
identities fall outside the retained session window, and that omission is labelled.
Membership-only changes are refreshed periodically. Search/filter deliveries by content
or receipt state, and activity by event type. No matches differs from an empty hub.

Last update is the last successful snapshot fetch. During an outage the last snapshot
remains visible as stale; it is not current service state. Reconnection refreshes it.
Pause updates freezes visible data and discards incoming activity; Refresh now fetches one
snapshot while staying paused. Resume updates fetches fresh data and resumes live activity.
The feed retains the latest 200 events since the page connected; it is not a durable audit
log. Marked read means a header was shown, a body was served, or an explicit ack occurred;
it does not prove that the requested work was completed.

For an explicitly reviewed removal of synthetic records, use the separate
[test-data cleanup procedure](CLEANUP_TEST_DATA.md). General retention/prune remains disabled.

## Step 7 day-long acceptance

The automated smoke checks cover specific failures and recovery. The MVP plan additionally
requires a real day of use without querying SQLite manually. Record that observation
separately; a short smoke run does not satisfy it.

1. Record the start time, runtime/vendor versions and launch policy. Run doctor and status;
   resolve failed checks and record any unknown/not-configured checks that are outside the
   setup in use (for example, an unconfigured Codex hook installation).
2. Use two Claude sessions for normal coordination. Observe sends/replies, decisions and
   handoff through MCP and the dashboard. Use status/logs when investigating problems.
3. During the day, close one session and verify the other still works. Exercise an intended
   hub restart: inspect disconnected/stale status, then restored connectivity and queue
   drain without resending queued messages. Stop `logs -f` with Ctrl-C when finished.
4. After a full day, record end time, unexpected failures, any manual repairs, queue state,
   and whether anyone needed to query SQLite. Keep the criterion open if the observation
   period is incomplete or a database query was needed to understand a failure.

Use this record in `docs/sdlc/m1-operability/` after the observation:

```text
Start / end (UTC):
Node / Claude versions and launch policy:
Doctor failed / unknown checks and disposition:
Messages, boards and handoff exercised:
Session exit / hub reconnect observations:
Unexpected errors or manual repair:
Final hub connection / outbox:
SQLite opened manually: yes/no; reason:
Outcome: passed / failed / incomplete
```

Git initialization and publishing remain step 8. Choose a license before publishing.

Historical licensing note: earlier statements about an unchosen license describe their
dated checkpoint. MIT was selected for public preparation on 2026-10-29; see the root LICENSE.

## Optional feedback monitoring

Maintainers can run an independent, persistent observer for `kommutator-feedback`.
It records triage and sends FYI thread replies using an existing local Codex login;
it does not make code changes. See [Feedback observer](FEEDBACK_OBSERVER.md) for
installation, status, recovery and stop commands. Ordinary client and hub installations
do not require this service.

## Optional release deployment

A plugin update does not replace the shared running agentd. Operators who explicitly
authorize automatic local hub and daemon upgrades can enable the separate
[release deployment timer](LOCAL_RELEASE_DEPLOY.md). It preserves the default key/data
paths and loopback port, waits for qualified releases, and blocks uncertain failures.

## Optional bounded hub phase evidence — source candidate

The source candidate can record bounded dispatch, transaction and local reply-submission
phases. It is not part of the released 0.19.2 behavior described by this guide, and synthetic qualification is complete within the low-load envelope. Production collection is disabled and has not
been authorized by the synthetic test results. See the
[implementation](sdlc/storage-phase-diagnostics/implementation.md),
[qualification runbook](sdlc/storage-phase-diagnostics/qualification.md) and
[independent QA](sdlc/storage-phase-diagnostics/qa.md).

The standalone entrypoint reads two explicit startup settings:

| Setting | Meaning |
| --- | --- |
| `KOM_HUB_PHASE_DIAGNOSTICS=1` | Requests optional capture; omitted or any other value leaves it disabled. |
| `KOM_HUB_PHASE_DIAGNOSTICS_FILE` | Absolute path for a new file in an already existing private directory outside source and database files. |

No HTTP/MCP toggle exists. The exporter creates the file exclusively with mode 0600 and
rejects existing files/symlinks and unsuitable directories. Header completion precedes
admission; startup does not wait for diagnostic I/O before listening. An invalid setting
or unavailable destination disables diagnostics while the hub continues startup. At most
one static warning is emitted per failure path/capture; paths, environment values and raw
errors are not printed by this diagnostic facility.

The capture contains a random nonce, process PID, sanitized build version, static phase/
method enums, numeric local ordinals, counters and clock anchors. It excludes message
content, SQL, request/domain identities, credentials, paths and arbitrary exception text.
Treat it as private operational evidence even though application payloads are excluded.

Resource ceilings are a 1,024-slot numeric ring, one pending asynchronous write, at most
64 records/32 KiB per one-second drain, and at most 512 encoded bytes per record. Counters
and minute anchors consume drain capacity. Capture ends at one hour or 8 MiB including
outstanding bytes, with a reserved 1 KiB for one best-effort final summary. Full buffers
drop new records. There is no rotation, retry or automatic restart; disable the setting
for subsequent launches and retain/remove the private file under the operator's policy.

A blocked hub cannot drain until it resumes. Missing phases or summary can reflect loss
or process termination and never prove idleness, health or non-commit. A returned COMMIT
is not evidence of reply receipt; local send submission is not a read acknowledgement.
Use monotonic durations only within the capture, and correlate external probes using
verified process birth and wall-anchor uncertainty. Conflicting anchors and unbracketed
tails cannot support precise wall-time joins.

Closing the server stops capture without awaiting the exporter. Pending filesystem
requests may nevertheless extend Node's natural process lifetime, including during open,
write or handle close. There is no bounded-exit guarantee under permanently stalled OS
I/O and no new forced-exit policy. Diagnostic writes also share disk/I/O resources.

Any production proposal must additionally establish
that peak rate, arrival bursts and event/transaction mix fit a passing low-load cell.
Four tested 1/2-RPC/s cells showed useful synthetic coverage; safety-only overload results
at 5/10/50 RPC/s do not extend that scope. Higher, burstier or unknown workloads remain
excluded. Live configuration/restart requires the ordinary maintenance authorization and
announcement; this documentation performs neither. Existing queue uncertainty and receipt
rules remain unchanged.


## Watch a joined topic from an existing session

Use `whoami` to obtain the exact hub session ID, and join the topic through that session
first. Then run this opt-in command on the same machine as its daemon:

```sh
kom watch --session <hub-session-id> --topic kommutator-feedback
```

The default observes future messages only. To replay or resume, add `--since-seq 0` or the
last successfully handled event's `header.seq`. There is no cursor file: save that number
if you need restart continuity. Events can repeat after a crash. A message already marked
read by a hook remains observable; watch output never marks anything read or handled.
Only headers are emitted, one JSON line per eligible message, labelled untrusted peer
content. Use the session's ordinary read tool if you need the full body. Empty polls are
silent. Connection/state changes go to stderr. DND and gone pause the cursor; FYI and
hop-limited messages are skipped. Leaving the topic removes authorization. While locally
paused, the watch makes no hub request; membership loss is detected on its next active
poll. It emits no content or cursor advancement during the pause. Ctrl-C stops.
The command does not start a daemon, create a session or join a topic for you. Update both
hub and daemon if the watch method is unsupported.

For a bundled Claude plugin, use the verified installed plugin path's `bin/manage watch`
with the same arguments. For hosted Codex use its installed `bin/launch manage watch`.
An already initialized hosted client can run management help from a read-only cache;
the launcher validates its private cache without rewriting permissions or taking an
installation lock. A cold installation still needs write access. Help succeeding does
not prove watch can connect: the command environment must also permit access to the local
daemon socket. Permission errors report a fixed local IPC diagnostic; use an authorized
environment with that access rather than weakening cache permissions or bypassing a sandbox.
Resolve the actual path from your vendor's installed-plugin metadata; do not guess a cache
version or assume a plugin-root environment variable exists in a terminal.

Claude's Monitor tool can run this process and consume its output lines as events. Its
observed documentation specifies a five-minute default and thirty-minute maximum lifetime
(ten minutes noninteractive), so renew explicitly as needed. Empty process polls use no
model turns; events and renewal may. Native monitor execution is not an acceptance claim
until observed on the installed vendor. Codex native idle wake and automatic monitor
installation remain separate gates. This command does not change ordinary topic wake rules.

Explicit `kom doctor` and MCP caller `status` include private `hook_observations`. A fixed
64-slot local ring stores only event, fixed outcome, timestamp and hashed root. Files use
0600 and the directory 0700. `attempted` without a later outcome, missing records, partial
writes or overwritten slots mean **unknown**, not successful delivery. A hook which never
runs cannot report itself. `output-written-ack-unverified` distinguishes visible output
from a failed acknowledgement. No observation is identity authority or a read receipt.

Interpret observations using the completed handler paths in
[`hooks.ts`](../packages/cli/src/hooks.ts) and the bounded best-effort storage in
[`hook-observations.ts`](../packages/cli/src/hook-observations.ts):

| Observation | Meaning / limit |
| --- | --- |
| `attempted` only, missing or incomplete | Outcome unknown; no successful completion established. |
| `success` | That hook handler completed. SessionStart only checks identity; a poll can return no headers. This is not a universal delivery receipt. |
| `output-written-ack-unverified` | Output was written, but acknowledgement was not confirmed; inspect the fixed phase/reason. |
| `failed` or another failure outcome | A local hook path failed or stopped early; phase/reason identifies the observed boundary, not the historical cause. |
| `retired-locally` | Local SessionEnd retirement preceded registration rejection; remote retirement is not established by this observation. |

Reloading a plugin alone does not prove that SessionStart executed. Check fresh event
observations for the intended session; missing evidence remains unknown. With capability
`hook`, delivery waits for the next supported hook opportunity. An inbox header's `wake`
flag records the hub's decision, not an idle turn starting or a delivery acknowledgement.

## Optional MCP message length reminders

Set `KOM_SEND_SOFT_LIMITS` in the MCP process environment and restart the client.
For example, to advise on a team topic, a project topic and the dynamic project address:

```sh
export KOM_SEND_SOFT_LIMITS='{"topic:team":500,"topic:project:org/repo":800,"@project":600}'
```

The explicit address determines the rule. The smallest matching limit applies to
a mixed audience. A confirmed, non-replayed send over that limit includes
`length_warning` with body `length` and `limit` in UTF-16 code units. Delivery
is unchanged. The warning contains no audience count or token estimate. The
default is off. Use integers from 1 through 64000 and a JSON map no longer than
16384 code units. Invalid configuration disables the entire map with a generic
stderr warning.

## Reconcile an uncertain MCP send or ack

The shim now checks the local operation journal once after an uncertain submit
response, subject to the original owner checks. This can take up to five extra
seconds. It issues no second send or acknowledgement.

Keep the returned `operation_id`, including when the tool reports a timeout. Call
`operation_status({ operation_id })` from the same session owner. The lookup is local;
Claude skips its remote identity preflight but still checks local generation and ownership.
A new IPC connection may still wait for ordinary hello work.

- `confirmed`: the daemon durably observed a successful hub response. For sends this
  confirms storage/routing, not recipient read. Ack counts describe the last confirmed
  attempt; counts from a lost original response cannot be reconstructed.
- `queued`: this exact outbox entry remains; a previous hub attempt may have committed.
- `blocked`: progress is stopped under existing outbox rules; prior commit remains possible.
- `unknown`: no authorized retained evidence. It does not establish non-admission or failure.

Do not blindly resend, clear the queue, or infer an operation outcome from queue depth.
Old daemons require an explicit compatible local upgrade; there is no fallback submission.
Confirmed observations expire after 24 hours and are capped at 256 per owner, with 4096
rows globally. An unresolved full journal rejects new tracked admissions before enqueue.
A lost outer MCP response can lose its UUID; no content matching or global listing exists.

Schema4 rollback must preserve the current state database. Prefer a compatible fix forward.
A pre-upgrade backup alone is insufficient if any work was admitted after the snapshot;
restoration needs proof of no such work or separately reviewed lossless reconciliation.

## Stop reconciled blocked work locally

`kom outbox inspect --id <positive-integer>` previews exactly one retained row from
an already-running local daemon. It never starts the daemon. The preview includes
safe metadata, payload/replay digests, eligibility and a full revision, without
message bodies, credentials, raw replay keys or arbitrary rejection text.

Only explicitly RPC-rejected `message.send` and `board.put` rows can qualify.
Pending work, receipts, lifecycle operations, unknown errors, missing owners,
contradictory observations and in-flight requests fail closed. A former owner's
retained row can be inspected by the local operator; this does not give the current
session access to that owner's operation observations.

The implemented, unreleased historical-address amendment lets otherwise eligible
retained sends contain old destination syntax such as a bare topic or handle.
It preserves recipient/body bounds, envelope and replay validation, owner and
observation checks, and the exact-row revision. Other malformed records still
fail closed. New sends still require valid address syntax. A daemon without this
amendment can report `malformed-record` for these legacy rows; upgrade to a release
containing the amendment and inspect again. Do not edit stored addresses or resend.
`--reason` accepts only `work-reconciled`, including for historical addresses.

After independently reconciling the work and obtaining explicit operator approval
for this exact row, use the preview's full revision and a fresh UUID:

```sh
kom outbox dispose --id <id> --revision <full-revision> \
  --request-id <uuid> --reason work-reconciled --reference <nonsecret-ticket>
```

Keep the exact arguments until the result is known. If its response is lost,
repeat those exact arguments and UUID: a committed request returns its original
audit even after daemon restart. A changed or unused revision requires a fresh
inspection; never silently refresh and apply. Reusing a committed UUID with changed
arguments fails. References must be printable ASCII, 1–256 characters, and must
not contain secrets. Do not bulk-dispose rows or use this as a retry command.

Disposition stops further local attempts only. A previous remote commit remains
possible; it does not confirm delivery, acknowledge receipts, delete retained work,
repair history or authorize resending. The row, replay key and immutable audit
snapshot remain. `operation_status` keeps its existing strict wire format and may
still report `blocked`; the CLI inspection is the source of disposition metadata.
Active queue depth/health exclude disposed rows, while `disposed_count` and an
explicit warning keep retained dispositions visible. Audit retention is bounded
at 1,024 entries and 64 MiB of charged retained data; reaching either limit refuses
new dispositions without pruning anything. There is no undo or replay action.

These commands use the private local CLI socket, not MCP, the dashboard or hub RPC.
The local CLI identity is a same-user trust boundary, not proof of human consent.
Installing this feature or deploying a release does not authorize disposing any
production row. Back up with `VACUUM INTO` before an approved operator action.

## Interpret requested names and delivery policy

Inspect the actual name/handle returned by MCP `set_status`, including `name_resolution`
for an explicit name. A resolved suffix is a successful allocation, not acceptance of
exact-name ownership. Repeating the same requested name retains its previous resolution;
it does not acquire a newly freed name. A queued update has no confirmed result. Choose a
different explicit name if needed; no automatic retry, takeover or queue deletion is implied.
The hub reserves names until terminal end (`ended_at`), not merely a displayed `gone` state;
there is no guaranteed release interval inferred from the status label.

Hook delivery with `wake:on` runs at supported hook opportunities, not by starting an idle
window. After a new hub identity is created, begin with `inbox(unread_only:true)` rather than
using a polling cursor copied from the predecessor. Stable handles do not identify mailboxes.


### Codex hook approval after a plugin upgrade

An open-thread hook inventory is not sufficient evidence that a changed plugin
bundle is approved. In the observed Codex installation, listing by thread ID
reported trusted hooks while listing for the project cwd reported the same five
hooks as modified. Runtime approval and hook execution remain separate from
MCP registration and daemon connectivity.

Use the native approval flow for the current checkout and installed bundle; do
not copy trust from a stale thread inventory or another version. Verify actual
new hook execution afterward. An attempted-only observation is incomplete and
does not prove success or receipt. See the versioned
[rollout evidence](../spikes/evidence/2026-11-29-hook-activity-cwd-rollout.json).
