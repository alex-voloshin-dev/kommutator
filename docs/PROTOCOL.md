# kommutator protocol (draft)

One JSON-RPC 2.0 schema serves both hops. The Zod schemas in `packages/protocol/src/`
are the source of truth; this file is the human-readable index. `hello.ts` owns the
canonical IPC hello schema, vendor enum and protocol version; `schemas.ts` references
that exact schema in `Methods["ipc.hello"]`. The narrow `/hello` export preserves
wire validation while keeping unrelated RPC schemas out of early hook authority.

| Hop | Transport | Framing |
|---|---|---|
| shim / hook → agentd | unix socket `~/.kommutator/agentd.sock` (named pipe on Windows later) | newline-delimited JSON |
| agentd → hub | one WebSocket, `Authorization: Bearer $KOM_KEY` | one JSON-RPC message per text frame |

`PROTOCOL_VERSION` is sent in `hello`; a mismatch logs a warning on both sides (no
negotiation in the MVP). One frame is at most 1 MiB (`MAX_FRAME_BYTES`) on either hop.
Oversized RPC results return `-32011` with the original request id, never a truncated
success. Narrow `session.list` by topic/role/state and `board.get` by key; page board
history as below. An error serializing a mutation result does not undo its commit: keep
the original replay key when retrying.

The stable hub deployment default is TCP **8787** for both HTTP and WebSocket, including
Docker port publication. Endpoint overrides are deployment configuration; they do not
change the wire schema or protocol version. The interim single-LAN-subnet access policy
is defined in DESIGN §12 and the deployment runbook; KOM_KEY remains required.

## Caller identity

Every session-scoped method carries `session_id`. A shim never chooses it: agentd binds each
IPC connection to one session at `ipc.hello` and stamps `session_id` on every forwarded call.
The hub authorizes each call against that session's topic memberships (boards, session lists)
and derives authorship from it (board `author`, message `from`).

An established exact Claude process owner retains its persisted project for identical cwd;
each explicit caller/daemon project assertion must match even on first registration;
remove or correct stale KOM_PROJECT rather than relying on Git to override it. Inferred
Git changes do not retarget established owners.
Private versioned checkout selection (`project-contexts.json`, DESIGN §19) is CLI-managed local
configuration, never a new MCP argument or reserved-topic membership bypass. New owners at
an exact selected cwd require fresh matching normalized Git evidence before registration.
Activation requires compatible daemon restart plus a new Claude OS owner/conversation or independent
Codex root; an existing Codex root retains its project across reload/resume. Existing boards,
authors, versions, generation/birth/retirement fences and predecessor eligibility are unchanged.


`ipc.hello` (shim, hook or CLI → agentd, once per IPC connection) carries the facts that binding
needs: `client` (`shim` | `hook` | `cli`), `pid` (the shim's own pid, which dies with the agent; a
hook's own pid), `ppid`, `cwd`, `vendor`, `vendor_session_id`, MCP `client_info` (shim),
optional caller `project_key` (`KOM_PROJECT`) and, for Claude Code hooks, `endpoint`, `token`,
`permission_mode`, `inbound_policy`. Vendor facts stay host-local; the resolved project key
is part of the public session. Claude binding requires both `vendor_session_id` and
observed process ownership (`ppid` plus its process birth). The hook's payload `session_id`
is authoritative for the current conversation. The shim's launch
`CLAUDE_CODE_SESSION_ID` is a legacy hint that can become stale after interactive resume;
concurrent Claude processes can also share the same conversation ID. Each provable live owner gets its
own hub identity and handle. The bundled MCP bootstrap relays its own observed parent PID
to its runtime child; manual shims use their direct parent. Missing or ambiguous ownership
fails explicitly, never selecting another owner by cwd. Without a vendor ID, a unique
owner match is still required. Bound peers cannot follow a replaced or ended owner; ownership is rechecked after
asynchronous probes/flushes/reads. A live hook-only owner does not require a native socket.
A unique prior owner may be resumed only with positive process-exit/PID-reuse evidence
and matching cwd/project;
otherwise register separately. Cold Claude context/registration is process-scoped, and
SessionEnd removes only that owner's replay authority before delivery-module loading.
Its durable generation end marker also lets agentd reconcile an interrupted notification
on startup, sweep, status or session listing through the existing session.gone outbox.
Status triggers background reconciliation and returns a local snapshot without waiting
for marker reads or hub acknowledgement; session listings await their normal flush.
Missing marker evidence never implies retirement. Bundled Claude plugins additionally
send optional positive `owner_generation` from their exact owner-scoped SessionStart journal.
A higher generation retires previous same-owner conversations; stale/missing generations
after fencing and equal generations naming another conversation are rejected. A shim
reopens its pinned IPC connection on generation change, even if its launch environment
still names the earlier conversation. Generation tombstones prevent ended registration
fallback, and delayed calls never replay against a successor. Duplicate resumed owners sharing a
native endpoint are downgraded to hook delivery; the shared socket is never used for private
traffic while ambiguous. `hello` (agentd → hub) identifies the host only.
An unbound manual Claude shim with an explicit vendor ID may wait up to 250 ms for
already accepted matching hook registrations when its exact owner record is absent.
Completion is not identity authority: saved and freshly probed process birth must
match, and fresh registry generation/retirement/ambiguity checks still apply. No new
registration, retry or fallback identity is created; hook deadlines are unchanged.
See DESIGN §19 for the bounded recovery contract.
The shared daemon runtime contract is 4; plugin clients reject earlier daemons and request
an explicit local restart rather than using unsafe old binding behavior.
Claude hook/shim bindings require local `runtime_contract: 4`, including manual generation-zero
hooks. Missing or unsupported values fail before binding. Upgrade all lifecycle hooks/MCP and
start a new OS process; same-live-PID legacy migration and mixed hook writers are unsupported.
Schema 5 preserves legacy rows without inferring timezone conversion; tagged Linux birth uses
boot ID and exact start ticks. Cross-format birth differences are unverified, not proof of exit.
Local state schema 4 adds bounded owner-scoped mutation observations and preserves `goneReason` without changing hub records or the runtime
contract. A current positive-generation hook can revive only a liveness-retired matching
owner. Explicit SessionEnd, superseded and legacy unknown retirements require a newer
SessionStart or proven replacement process. Unavailable process probes do not establish
exit; only definite exit or changed birth retires a record. Lifecycle/heartbeat logs include
session identity and bounded reason/code categories, never arbitrary error payloads.


Codex/local Work uses MCP tool-call `_meta.sessionId` and `_meta.threadId` for root
identity. They must be valid, equal IDs; missing/conflicting identity and fork calls fail
explicitly. A shim routes each root through its own pinned IPC connection with
`vendor: codex` and `vendor_session_id`; tool arguments cannot choose authorship.
Codex hooks report payload `session_id`, with an explicit vendor launch flag. Environment
IDs and cwd are not substitutes. The shim registers and owns liveness; hooks bind only an
existing root, so a SessionStart before the first MCP call safely does nothing. Hook
identity is the root session tree, not a separate subagent identity. No hub wire or
SQLite schema change is required.

Claude SessionStart may omit `permission_mode` (observed on 2.1.310). Its absence means
unknown, not `default`; later hooks may supply it. Neither that field nor the token alone
proves native delivery. `inbound_policy` is a host-local declaration from the launch
variable `KOM_CLAUDE_INBOUND_POLICY` (`default`, `accept`, `hold`, `refuse`); it never changes
Claude settings and is not sent to the hub. M1 requires explicit accept for bypass sessions.
Launch-scoped facts reset on process replacement/revival; an omitted marker on a new launch
cannot inherit the prior launch's accept declaration.
The `cli` role is for owner-local management; it does not bind a model session. Session
`capability` can be refreshed by daemon-owned `session.upsert update` after hook facts arrive;
MCP `set_status` cannot override it.

## Identifiers

Session names, host short names and roles share one grammar, `[a-z0-9][a-z0-9_-]{0,62}`
(`Ident`), lowercased on input; everything that can appear in an address is validated by it at
registration and rename. One live session per handle; a clashing name gets a `-<n>` suffix.

## Methods

| Method | Params | Direction | Shim tool |
|---|---|---|---|
| `ipc.hello` | see "Caller identity" | shim / hook / CLI → agentd | — |
| `hello` | `host, agentd_version, protocol_version, capabilities?` — bounded optional feature offer; shared-owner operations require protocol 1 and `shared-desktop-source-v1` | agentd → hub | — |
| `session.shared.upsert` | Strict shared-source register/update/reincarnate; requires negotiated `shared-desktop-source-v1`; shared replay namespace with ordinary registration | agentd → hub | Future grant-bound shared source only; current daemon does not offer this feature |
| `session.upsert` | `op: register` (`session` without id, `reg_id`) · `op: update` (`session.id` + name/role/status_line/wake/capability) · `op: reincarnate` (`session.id`, fresh `reg_id`) — see DESIGN §3; replays by `reg_id` return the same identity/incarnation | agentd → hub | `whoami` (first call → register), `set_status` (→ update, excluding capability); hook `SessionStart`; daemon restart (→ reincarnate) |
| `session.gone` | `session_id, incarnation` — ignored when older than the current incarnation | agentd → hub | hook `SessionEnd` |
| `deliveries.resync` | `acked: { session_id → highest seq acted on }` — hub re-emits `deliver` for unread rows above each mark; sent after every (re)connect | agentd → hub | — |
| `session.heartbeat` | `session_id, state` | agentd → hub | hook `PostToolUse` |
| `session.list` | `session_id, topic?, role?, state?` — defaults to non-gone sessions; explicit `state: gone` lists history; only sessions sharing a topic with the caller | agentd → hub | `list_sessions` |
| `message.send` | `session_id, message, idempotency_key` — key is an agentd-chosen UUID; a repeat returns the existing message. Topic expansion excludes the sender; explicit self handles still deliver. A direct reply to the parent's historical author handle fails if that handle now belongs to another session. Hub result: `{ id, deliveries, replayed }`. The shim's `send` tool returns `send.local`: that result as `{ status: "sent", … }` once acknowledged, or `{ status: "queued", idempotency_key, outbox_depth }` while the hub is unreachable — not a failure, not to be retried | agentd → hub | `send` |
| `inbox.list` | `session_id, since_seq, unread_only?, waking_only?, limit?`. Result: `{ headers: MessageHeader[], cursor, more }` — every header has the message `id` plus `seq`, `from`, `kind`, `subject?`, `preview` (first line, ≤ 200 code points), `thread_id`, `state`, `wake` (the hub's decision). Hooks use `unread_only` (oldest unread, no cursor); the Stop-time poll adds `waking_only` | agentd → hub | `inbox` |
| `message.read` | `session_id, id` (marks an existing delivery read; authors may also read their own stored messages without a delivery or receipt). Result: `{ message: StoredMessage, state }` | agentd → hub | `read` |
| `receipt.mark` | `session_id, ids[] (≤ 200), state`. Result: `{ ok: true, counts?: { requested, matched, marked_read, already_read, unmatched } }`; counts are distinct IDs in the caller's deliveries only. Old hubs omit counts (unknown); queued daemon results have no counts. `state: unread` stays a no-op with `marked_read: 0`. See DESIGN §19 for receipt diagnostics | agentd → hub | `ack` |
| `topic.join` / `topic.leave` | `session_id, name` — ad-hoc topics only; `project:*` and `global` are refused by the schema | agentd → hub | same names |
| `topic.list` | `session_id, discover?` — defaults to joined topics; true adds ad-hoc names/kinds only | agentd → hub | `list_topics` |
| `board.get` | `session_id, topic, key?`; also CLI-only unbound IPC with an exact live local session ID; hub ownership/membership checks unchanged | CLI → agentd → hub; bound shim → agentd | `board_get`; `kom board get/list --session … --topic …` |
| `board.put` | `session_id, topic, key, body, if_version?, protected?, op_id` — author derived from `session_id`; `if_version` required for an existing key, checked in the handler's transaction; `op_id` is an agentd-chosen UUID stored on the created version, so a replay returns that version (`replayed: true`) instead of a conflict | agentd → hub | `board_put` |
| `board.history` | `session_id, topic, key, before_version?, limit?` (1–10, default 10). Newest first; result `{ entries, more, next_before_version }`. Pass the returned exclusive version cursor while `more` is true | agentd → hub | `board_history` |
| `status` | — | shim → agentd, agentd → hub | `status` |

Limits are characters (JS string length): subject 200, body 64,000, board key 120, board
body 16,384, topic name 120, ≤ 20 recipients per message.

Local IPC helpers are not forwarded verbatim to the hub:

| Method | Local behavior |
|---|---|
| `operation.submit` | Strict `{ operation_id: UUID, method: "message.send" | "receipt.mark", params }`; shim-generated correlation, daemon-owned authorship/replay keys. Atomic observation/outbox admission. Success adds `operation_id`; compact send confirmation may omit deliveries explicitly. Never resubmit the same invocation |
| `operation.status` | Strict `{ operation_id: UUID }`; pinned shim owner only, no hub request or flush. Returns `unknown`, `queued`, `confirmed` with bounded typed result, or `blocked` with safe category/code and optional allowlisted reason. Unknown and foreign IDs are indistinguishable |
| `whoami` | Returns `{ session, topics }` after registration; missing/ambiguous binding is an error |
| `hook.poll` | `{ event, stop_hook_active? }` → `{ headers, cursor, more, block, session }`; Stop uses current wake policy and its one-shot latch |
| `hook.ack` | `{ ids }` → queued read receipts for headers already flushed to stdout |
| `daemon.status` / `status` | Local daemon/queue health and hub reachability; optional CLI-only `caller` selector adds read-only exact-owner registration health; excludes vendor credentials |
| `daemon.diagnostics` | CLI-only read-only checks of live registered Claude socket presence and Codex shim liveness/observed hook polls; returns `claude_sessions` and `codex_sessions` (`id`, `shim_alive` as true/false/null for alive/dead/unverified, `hook_events`), never socket paths or tokens |
| `daemon.runtime` | CLI-only strict `{}`; pure bounded version/runtime-contract check used by plugin lookup preparation, with no reconciliation, flush or hub work |
| `daemon.shutdown` | CLI-only graceful shutdown; CLI restart confirms listener absence after a reset before spawning (DESIGN §19) |
| `session.dnd` | CLI-only `{ wake, session? }`; target local ID/handle or all live local sessions |
| `human.send` | CLI-only `{ message }`; human origin requires the CLI's stdin TTY, otherwise agent origin and no force wake |

The daemon stamps identity and replay keys on forwarded session methods. A shim cannot
choose `session_id`, `idempotency_key`, `op_id`, `reg_id`, lifecycle operations, or capability.
The local socket protects the OS user boundary, not mutually hostile processes of one user.

## Notifications (hub → agentd)

| Method | Params | Meaning |
|---|---|---|
| `deliver` | `message: StoredMessage, session_id, seq, wake` | `message` always has the hub-assigned `id`, `thread_id` and `created_at`. `wake` is the hub's instruction for this delivery (wake rule applied, including `force_wake`); it is not the session's `wake` policy. `seq` is per recipient, gap-free, from `sessions.next_seq` |
| `config` | `coalesce_ms, hops_max` | runtime limits |

## Addressing

Topic targets include existing subscribers other than the sender even when their sessions
are `gone`/ended.
The send transaction records their deliveries and sequences without a live notification;
reincarnation followed by resync exposes the unread backlog. Direct handles, roles and
`all` remain live-only. Recipient authorization is fixed at send time: later joins do
not grant old messages, and later leaves do not revoke existing deliveries. No historical
backfill is inferred for messages omitted by older hubs. Wire schemas are unchanged.

```
author@laptop            one session (name@host; host is the short name from config.json)
@role:executor           every session with that role
topic:project:<key>      every member of a topic
@project                fresh active/idle peers in the sender project
all                      everyone
```

New sends validate address syntax at MCP, agentd (before outbox insertion, also offline)
and the hub. Stored message schemas remain permissive for historical records. MCP
returns bounded syntax guidance; raw IPC and hub schema failures use their generic
invalid-parameter errors. Validation does not guess whether a named topic or session exists. `reply_to` requires the full message ID; a missing or inaccessible parent returns
the same error with full-ID guidance. Prefixes are not resolved and access checks are unchanged.

See `packages/protocol/src/address.ts` and `ident.ts`.

Codex diagnostic hook events are process-local evidence collected after successful hook polls;
they reset when the daemon restarts or the session launch changes. They prove observed calls,
not that a model consumed context or that a desktop window supports native wake.

Plugin-local hook observations added by status/doctor may also include fixed `reason` and
`phase` values for a failed hook. These private bounded records distinguish local IPC timeout
from registration rejection and identify connection/hello versus the active hook operation;
they contain no raw error text, parameters or paths. Legacy records remain valid. This adds
no hub/IPC method, runtime contract or receipt authority. An interrupted or missing observation
remains unknown, and `output-written-ack-unverified` does not become delivery confirmation.

## Plugin-local setup (2026-10-28)

The stdio MCP entrypoint additionally exposes argument-free `setup_status` and `setup_start`.
They do not forward to the hub or select a session. `setup_status` returns `configured`;
when configured it also returns `daemon` (stopped/compatible/incompatible/unavailable),
`client_version`, `expected_runtime_contract`, nullable `daemon_version` and
`daemon_runtime_contract`, and `recovery` when action is needed. `setup_start` returns
configuration state and, only when needed, an expiring private loopback form URL.
A failed local daemon probe may also return `probe_failure`: fixed method
`daemon.status`, an allowlisted phase (`ipc-connect`, `ipc-hello`, `ipc-request`,
or `unknown`), reason (`timeout`, `transport-error`, `rpc-rejected`, or `unexpected`),
and an allowlisted code or `null`. The method identifies the intended probe; the
phase identifies where it failed, including connection or hello before that request.
Arbitrary error text, paths, parameters and credentials are excluded. This optional
plugin-local diagnostic changes neither daemon classification nor the IPC wire schema.
MCP `status` calls `daemon.status` through a separate CLI-only read-only IPC connection.
Claude plugins attach a `DaemonStatusParams.caller` selector from the current private
registration: `{ vendor: "claude-code", vendor_session_id, pid, process_started_at,
owner_generation? }`. The daemon verifies current process birth and re-reads the exact
owner/generation after the probe; it never binds or revives the selected session. The
optional result `caller` contains `state` (`active`, `gone`, `unavailable`, `conflicting`,
`unverified`), an exact `session_id` when matched, `reason` for gone records and actionable
`recovery` for non-active states. Non-active caller health is degraded even when global
transport is healthy. Missing private registration is explicitly unavailable, and older
daemons without caller diagnostics are unverified. Neither path treats transport health
as proof of a working mailbox.
It does not need session registration and never starts or restarts the daemon. Hub credentials never appear
in MCP parameters/results. Plugin root identity and project association require explicit
vendor selection, exact Codex call metadata and a matching private hook cwd observation;
missing/ambiguous context is an error. The hub/IPC wire schemas are unchanged.

`daemon.status` reports `runtime_contract: 4` for plugin compatibility preflight. This is
additive for existing CLI clients. Plugin MCP/hook clients refuse an active daemon missing
this exact contract; they never infer compatibility from the legacy `0.0.0` version.

`topic.join` results include `ok: true`, `created` (new topic) and `joined` (new
membership). Flags describe mutations in this call, not the original replay. `topic.list`
discovery returns the same name/kind records as joined listing; it does not expose members
or board contents, grant membership, or reveal another project's topic.

## Ad-hoc topic names

New topic creation via `topic.join` rejects all whitespace, including tabs/newlines and
Unicode whitespace. Separate words with `-`, for example `kommutator-feedback`. The
`NewTopicName` schema expresses creation validation. General `TopicName` remains compatible
with existing legacy records: joining, reading or leaving an existing spaced topic remains
possible for history and replay. No automatic topic renaming is performed.

## Operator-retired replay keys

The schema-6 hub retains content-free tombstones for explicitly removed test registration,
message and board-operation keys. A retry with a retired key returns conflict (`-32009`)
instead of creating new data. Normal authentication/identity checks still apply. No cleanup
RPC or writable dashboard route is exposed; the exact-manifest cleanup is an offline operator
command. Existing messages, delivery sequence counters and unrelated replay keys are retained.

## Read-only topic observation and caller diagnostics

`watch.poll {session_id, topic, since_seq?, limit?}` is an unbound **CLI-only** management
call on IPC and an authenticated host call on the hub. Agentd requires one exact existing
local session ID. The hub requires ownership and current topic membership and queries only
that recipient's deliveries with an exact stored topic target. It includes read headers;
watch never creates a registration, membership or receipt. Result:
`{headers, cursor?, more, state: "watching" | "dnd" | "gone"}`. Default limit is 50, maximum
100. Missing `since_seq` captures the current highwater without backlog. An explicit cursor
pages after that sequence. Empty pages advance to the transaction's highwater; full pages
stop at their last header. FYI and hops above three are excluded without reading them.
DND/gone pauses preserve the input cursor (absent stays absent). Agentd rechecks local
lifecycle and DND after receiving the hub result. A local DND/gone pause returns without
contacting the hub: membership changes are checked at the next active poll, with no
content or cursor advancement while paused. Unsupported peers fail explicitly.

Read-only `daemon.status.caller.vendor` accepts `claude-code` or `codex`. Codex callers
supply the validated per-call root ID and actual shim PID/process birth; no environment
root or cwd fallback is allowed. This selector does not bind or register the caller.
An older daemon without caller evidence yields unverified, even if transport is healthy.
Codex registration itself defers when process birth cannot be observed.

IPC error `-32030` means hub unavailable or request timed out; `-32031` means the daemon
is stopping. Neither is proof of mutation failure or a persisted queue entry. Inspect
status before deciding whether to resend. Unexpected errors remain redacted.

## MCP presentation controls

The MCP shim supports local response projections; these options are never forwarded to
agentd or the hub. Wire method parameters and result schemas above remain unchanged.

- `status({ detailed?: boolean })` defaults to a summary. It replaces `sessions` with
  `session_counts: { total, by_state }` and `outbox` with
  `outbox_summary: { total, blocked, oldest_age_ms }`. Caller registration/recovery,
  daemon version, runtime contract, hub/health, outbox depth, hook observations and last
  errors are preserved. `detailed: true` returns the full existing payload.
- `board_put({ ..., include_body?: boolean })` omits `entry.body` unless `include_body`
  is true. All remaining entry metadata and `replayed` are preserved.
- `list_sessions({ ..., compact?: boolean })` remains full by default. `compact: true`
  retains each session's `id`, `handle`, `vendor_session_id`, `vendor`, `host`, `role`,
  `state` and `status_line`; requested server-side filters are unchanged.
- `inbox({ ..., preview?: boolean })` remains full by default. `preview: false` removes
  only each header's preview; full IDs, sequence, unread state, wake decision, subject,
  thread, cursor and `more` remain unchanged. Listing does not acknowledge messages.
  `unread_only: true` intentionally ignores `since_seq`; for incremental polling use
  `unread_only: false` and pass the returned cursor as the next `since_seq`.

No projection prunes history, changes membership, authorizes offline reads or creates receipts.

## Tracked MCP mutation observations

MCP send and explicit ack generate a fresh operation UUID before resolving the client.
Transport errors expose that UUID with `outcome: unknown` and lookup guidance. Old daemons
reject the dedicated local methods; the shim requests a local upgrade and never falls back
by sending an untracked mutation. Legacy clients and hub methods remain unchanged.

The immutable owner snapshot is captured during the original shim hello before its flush,
covering local key, vendor/root, PID/birth, generation and lifecycle epoch. A daemon-assigned
hub session UUID attaches once; neither replacement Codex shims nor retired Claude owners
can use predecessor observations. Failed hello cannot track operations. A consecutive,
validated refresh of the same uninterrupted live Claude owner atomically transfers its
observations to the refreshed generation; old connections stay fenced. Gaps, retirement,
process/project/endpoint replacement and A → B → A do not transfer. See DESIGN §19.
Tracked submit returns after its own durable settlement without awaiting unrelated
outbox work; disconnect does not cancel or replay an admitted operation.
For Claude tracked submits, the wrapper preflights the same UUID with local
`operation.status` rather than hub-dependent `whoami`. Existing binding/owner/generation
fences and pre-dispatch registration recovery remain; an already registered owner may
queue while offline. The lookup result never authorizes replay, and submit is dispatched
at most once. Direct lookup remains recovery-free; no new RPC or wire fields are added.

Confirmed send evidence means hub storage/routing, not recipient read. Ack counts belong
to the last confirmed hub attempt, not necessarily the original attempt; old-hub absent
counts remain unknown. Queued requires the exact outbox row; response loss can still mean
hub commit. A tracked submit returns its durable blocked observation instead of an unknown
transport error when that observation is available for the unchanged owner. Blocked errors
may include one exact allowlisted `reason`: `topic-membership-required`,
`recipient-not-found`, `reply-parent-unavailable` or `project-registration-required`.
Reasons are projected from the linked outbox rejection, not stored as new observation
fields; unrecognized text retains category/code only. MCP supplies fixed guidance and
marks a blocked initial mutation as a tool error; lookup remains a successful diagnostic.
Blocked never proves non-commit. A missing/expired observation is unknown and
authorizes no resend. Retention is 24 hours / 256 confirmed per owner / 4096 total, preserving
unresolved outbox work. Results are at most 65536 UTF-8 bytes; oversized sends use
`{ id, replayed, deliveries_omitted: true }`. See DESIGN §19 for crash and rollback limits.

## Project audience and feedback diagnostics (2026-11-13)

`@project` (trimmed, case-insensitive) is resolved by the hub from the owned sender's
project key, never caller-selected project text. A missing/null project rejects the whole
send before inserts with `whoami`/registration guidance. Sender and peers must belong to
that exact `project:<key>` topic. Eligible peers share the exact project key, are active or
idle, not ended, not the sender, and have a valid session heartbeat at least acceptance time
minus 60,000 ms (inclusive). Capture acceptance time once per transaction. This snapshot
is not proof of attentiveness or delivery. Existing audiences and wake rules are unchanged;
mixed targets union recipients and can widen scope or explicitly include self.

Store target type `project` and the sender project key as provenance, rendering `@project`.
Replay returns committed deliveries and sequences before resolving recipients again, including
zero recipients. Offline enqueue retains the shorthand and replay key; first hub acceptance
selects peers later. Never expand locally or fall back to global/topic membership. Upgrade
hub before daemon/shim; an old-hub rejection stays blocked with the same key and requires
inspection, not blind resend. Schema 7 fences old readers from the new target semantics;
atomic 5 → 6 → 7 and 6 → 7 upgrades preserve rows and replay authority. Back up using
VACUUM INTO and fix forward; never reset or restore old history merely to downgrade.

MCP registers complete strict objects. Unknown arguments reject the whole call before
client resolution, operation-ID allocation or IPC. Bounded schema guidance names allowed
fields and teaches `set_status({status_line: "Reviewing"})` and
`join_topic({name: "kommutator-feedback"})`; no silent aliases. Empty `set_status({})`
remains valid. Reply IDs remain opaque 1–64 characters with exact authorized lookup;
use complete IDs from inbox/read, never sequence numbers or prefix expansion.

Both MCP status modes add pure `health_details` after caller wrappers: current connectivity,
caller state (unknown evidence remains unverified), backlog counts and ages, at most five
oldest blocked ID/method/age examples with omitted count (ages are since enqueue, not
since first blockage), and historical `last_error_at`.
Blocked work keeps the legacy aggregate degraded and an outstanding-work warning; age does
not prove current outage, non-commit or safe resend. Preserve caller recovery and existing
compact/detailed fields. The projection adds no retries, receipts or mutations. Existing
status-triggered background retirement reconciliation and flushing remain unchanged.

## Bounded resync capability

Hub hello optionally advertises `capabilities: ["resync-page-v1"]`. Supporting daemons
use hub-only `deliveries.resync.page {session_id, after, through?}`. Safe nonnegative
integer cursors require `after <= through`. Result: `{session_id, through, cursor,
more, deliveries}` with at most 32 notifications and 512 KiB encoded UTF-8 result.
First-page highwater is captured transactionally; later pages repeat it. Nonterminal
cursor equals the last included sequence and advances; terminal cursor equals through.
No notifications or receipts are emitted by the method. Agentd commits deduplicated
rows under exact lifecycle/connection fences before advancing a transient cursor.
Legacy resync remains unchanged and retains its large-backlog limitation. Advertised
broken support is an error, not a reason for silent legacy fallback.

Hub schema 8 adds unread-sequence and message-target indexes atomically from 5/6/7,
without rewriting history; older hubs reject it. Runtime contract 4/local schema 5
remain unchanged. Back up and fix forward; see DESIGN §19 and LOCAL_RELEASE_DEPLOY.


For an explicit positive-generation Claude shim, hello may bind a previously registered
unchanged live owner locally without awaiting unrelated flush work. Exact owner/context,
fresh process birth and retirement-marker checks still apply; pending owner lifecycle work
uses ordinary synchronization. New registrations, hooks, Codex and manual generation-zero
paths are unchanged. See DESIGN §19; this adds no RPC fields or replay authority.

### Local retained-outbox disposition

Local CLI IPC adds strict `outbox.inspect { id }` and `outbox.dispose { id,
revision, request_id, reason: "work-reconciled", reference }`. IDs are positive
safe integers; revision is a complete lowercase SHA-256; request_id is a UUID;
reference is 1–256 printable ASCII characters. Executable request/result schemas
are in `packages/protocol/src/dispositions.ts`. Neither method is a hub/MCP API.
Both require an `ipc.hello` CLI peer and reject unknown fields.

Inspection returns bounded metadata, eligibility, sanitized rejection code,
payload/replay digests, revision and optional disposition audit. The revision
covers the exact retained row, linked historical observation, current local owner
record, existing disposition and a per-daemon random nonce. Applying rechecks these
facts synchronously in one transaction. Exact committed request replay precedes
nonce checking; changed arguments with the same request UUID fail.

Only blocked RPC-rejected sends/board writes qualify. Exact in-flight requests and
operation waiters exclude application. Active queue queries exclude dispositions;
retained queries preserve original rows/replay keys for observations. Flush callback
and registry-write guards prevent late callbacks from modifying disposed work.
Schema 6 adds bounded immutable audit snapshots; older runtimes reject it. Runtime
contract 4 and hub schema 8 remain unchanged. Session `operation_status` retains its
previous strict schema and ownership checks; no new outcome or field is added.
Daemon status adds `disposed_count` and a fixed warning outside aggregate issues.
Disposition never proves non-commit or authorizes resend.

Implemented, unreleased amendment (2026-12-02): local retained-send inspection uses historical
`Message` for destination syntax only; all other validation and recovery gates
remain intact. New sends retain `OutboundMessage` syntax validation. Request/result
schemas and strict operation outcomes do not change. See
[the amended contract](sdlc/malformed-outbox-disposition/tech-design.md).

## MCP name-update presentation

For an explicit name in `set_status`, a validated successful `session.upsert` response
is presented with `name_resolution` (`requested_name`, `resolved_name`,
`resolved_handle`, `exact_match`, plus static guidance on mismatch). This is an MCP
projection, not a hub wire result or extra mutation. It leaves queued responses and
status-only calls unchanged. A mismatch can be a retained allocation on replay, not
proof of a current collision. Hub allocation, occupancy and replay rules are unchanged.
Claude registration-reader failures preserve restart instructions and append a static
local authority category (missing/ended/malformed/mismatched/changed/unreadable, or
process-birth unavailable). No journal data or raw filesystem error is reflected.
This is error guidance, not a new RPC or authority-recovery path; see DESIGN §19.


## Reserved native-client contracts


### Dormant native transport prelude (N04)

The [reviewed native IPC design](sdlc/native-private-ipc/tech-design.md) fixes a
native-only prelude before any application bytes. Each body has an unsigned big-endian
four-byte length (1..512), followed by the exact ASCII JSON serialization of an array:

- Client: `["kom-native-ipc-v1","client",profileUuid,pid,birth,clientNonceHex]`.
- Server: `["kom-native-ipc-v1","server",profileUuid,pid,birth,clientNonceHex,serverNonceHex]`.
- Confirmation: `["kom-native-ipc-v1","confirm",serverNonceHex]`.
- READY: `["kom-native-ipc-v1","ready",clientNonceHex,serverNonceHex]`.

UUIDs are canonical lowercase, nonces are 32 OS-random bytes encoded as 64 lowercase
hex digits, and birth matches the exact native tagged grammar. There are no extensions,
noncanonical whitespace, JSON escapes or fallback identities. Incremental parsing handles
fragmentation and preserves read-ahead bytes under the byte budget. Unknown or mismatched
OS principal/PID/birth/profile, wrong order/echo/READY, or deadline expiry closes the peer
before exposing application bytes. Connect resolves only after validated READY and final
witness/profile checks; accept resolves only after complete local READY submission and
final checks. READY is transport readiness, never application admission or a read receipt.

Windows clients request individual read/write-data and attribute/synchronization rights,
excluding `FILE_CREATE_PIPE_INSTANCE`; server instance creation remains same-account code
inside the documented trust boundary. Both ends own native handles, never private Node
properties. Windows and WSL are independent. Existing Linux JSON-RPC remains unchanged.

The native transport has 256 total connection reservations, 8 listeners, 64 pending work
reservations partitioned 8 accept/8 control/48 data, 8 authenticating or ready-undelivered
peers, 16-KiB chunks, 2-MiB incoming/outgoing per connection and 32-MiB total retention.
Operation deadlines are 1..5000 ms and never restart at a chunk or prelude transition.
Cancellation closes logical epochs; kernel-owned buffers/credits remain until completion
is reaped. No cancellation or close establishes non-admission of previously sent work.

Framing retains the 1-MiB UTF-8 frame limit plus newline, single whole-frame writer,
16 queued frames per connection/64 process-wide, and at most 64 registered responses.
A partially submitted frame can never be followed by another frame on that connection.
Orderly EOF freezes request/writer admission and permits only preceding complete, valid
responses matching calls already registered on that connection. A native admission claim
fences request dispatch. Invalid trailing UTF-8 or missing newline is truncated-frame;
EOF drainage has one 100-ms native deadline. Hard authority invalidation overrides drain.
Private outbound `send`/`request` helpers require strictly increasing positive safe-integer
IDs per connection, burned on admission; generic incoming IDs retain existing semantics.
JSON framing additionally caps container depth at 64 and value/key nodes at 65,536.
The byte accounts are logical native/serialized retention, not exact V8 heap or RSS.
One charged completed undecoded frame may wait for existing request consumption to
release conversion headroom. The complete ownership, completion ordering, TSFN and
EOF-barrier contract remains in the reviewed design. No daemon integration or active schema/runtime version change follows
from this dormant transport amendment.


The [N10 hub wire amendment](sdlc/shared-source-hub/tech-design.md) defines active
`session.shared.upsert` and optional hello `capabilities` (up to 32 strings, 1–64 characters).
The hub advertises `shared-desktop-source-v1`; a connection must offer it with protocol 1
before acting as a shared owner. Feature support is compatibility, not grant authorization.
The authenticated daemon host remains the authority. Shared recipient notifications require
negotiation; unread deliveries remain recoverable. Ordinary callers can list and address
shared handles and read their own deliveries from shared senders.

The dedicated method has strict register/update/reincarnate objects. Register requires
host, `shared-` name, vendor other, scope shared-source, kind claude-desktop, explicit project,
wake off and capability none; it forbids client id/incarnation/handle/cwd/vendor_session_id.
Update accepts only id/name/role/status_line. Reincarnate accepts id/host/scope/kind and a
fresh reg_id, retaining stored project and settings. Both registration methods share the
existing global replay namespace; cross-branch reuse and adoption fail. Registered shared
results retain scope/kind and assigned handle; ordinary historical snapshots default to
session scope. Schema 9 migrates supported 5/6/7/8 without rewriting replay or receipt history.
See the amendment for exact fields, errors, migration and owner-method coverage.

The experimental `@kommutator/protocol/experimental-native` entrypoint retains reviewed
local candidate shapes; its public shared fields reuse active hub definitions. Protocol
version 1 / runtime contract 4 and daemon schema 6 remain active; runtime 5 / daemon schema 7
remain reservations. The current daemon does not offer the shared capability.
Current `ipc.hello` rejects `client: shared-source`. See
[DESIGN §19](DESIGN.md#reserved-native-client-and-shared-desktop-contracts-2026-12-04).

| Candidate schema | Shape and rejection boundary |
| --- | --- |
| `NativeProfileDescriptor` | Strict format/profile UUID/platform/environment/principal/directory identity/host. Platform and environment agree. Host uses the existing `Ident` contract so migration preserves configured POSIX host identity. Validation does not replace native ownership/filesystem checks. |
| `FreshNativeHostId` | Fresh initialization only: normalized prefix (1–30 characters) plus hyphen and 32 lowercase hex digits. Do not apply this generator constraint to an existing profile or rename its host automatically. |
| `NativeConversationHello` | Existing CLI hello fields, strict unknown-key rejection, protocol1/runtime5 and native PID bounds. It cannot carry source/grant fields. |
| `SharedSourceHello` | Exactly client `shared-source`, protocol1/runtime5, own PID, profile UUID and source UUID. No vendor, conversation, cwd/project, hook, endpoint, wake or credential assertion. |
| `SharedSourceChallenge` | Strict versioned nonce/connection/boot/profile/source/epoch/revision/PID/birth tuple below. These are daemon-observed/bound facts, not caller-selected authority. |
| `SharedSourceProof` | Exactly the challenge nonce and 32-byte HMAC proof, each 64 lowercase hex characters. No key field. Parsing is not proof verification. |
| `SharedSourceCatalogIdentity` | Nonsecret format/profile/source/project/revision/epoch/state projection. States prepared/enabled/revoked/retired; keys are never projected. |
| `NativeOperationOwner` | Strict conversation-v1 (existing opaque facts unchanged, optional pinned session) or shared-source-v1 (profile/source and mandatory pinned session). Shared facts cannot contain transient process/grant fields. |
| `NativePublicSession` | Strict session scope without source kind, or shared-source scope with kind claude-desktop, vendor other, nonempty shared- name suffix, explicit project, wake off/capability none and no vendor session/cwd. |
| `NativeFailure` | Only a fixed allowlisted category; no arbitrary remote text or secret-bearing details. |

All candidate UUIDs are canonical lowercase UUID text; epoch/revision are positive safe
integers with overflow rejected, not wrapped. Native PID is 1..2147483647. Process birth is
opaque exact text, 1..256 characters, without control characters; it is never coerced to a
JavaScript timestamp. Explicit shared project text is nonempty, bounded to 300 characters,
trimmed and control-free; native setup must additionally resolve its normalized project
meaning. Existing persisted CLI facts and active schemas are not reinterpreted.

The exact HMAC input is the UTF-8 encoding of the compact JSON string returned by
`serializeSharedSourceChallenge`, with this ordered array (no whitespace or trailing newline):

```json
["kommutator-shared-source-v1","<nonce>","<connection_id>","<daemon_boot_id>","<profile_id>","<source_id>",1,2,123,"<peer_birth>"]
```

Positions 7/8/9 in human one-based counting are grant epoch, source revision and observed
peer PID respectively; the last field is exact observed birth. The serializer validates
before serialization and does not compute/verify HMAC or create a grant. The source revision
is explicitly bound in addition to grant epoch. Strict shape, lowercase encodings and
JSON string escaping make object insertion order irrelevant. The server retains nonce
issuance/expiry in monotonic local state: 5,000 ms maximum, one outstanding challenge per
connection and one-shot consumption. Clock values are not client authority. Constant-time
proof comparison, private peer checks and catalog rechecks are required handler work;
none is enabled by this schema-only increment.

`NATIVE_LIMITS` fixes 256 connections, 64 pending native operations, 128 retained sources
and 4,096-byte private client credentials. `RECONNECT_CANDIDATE` fixes six fast slots,
delay ranges 0 / 5–10 / 15–30 / 45–90 / 120–240 / 300–600 seconds, 600,000 ms stable
credit with at least 30 ordered pongs and gaps at most 40,000 ms, then half-open at most
once per 3,600,000 ms. These constants describe the reserved DESIGN §19 recovery policy;
they do not replace the current reconnect implementation or change any RPC/hook timer.

Public scope is not permission to add fields to generic registration. The hub persists
immutable scope/kind and rejects mixed/generic adoption. Future local handlers must require
native proof and hub feature `shared-desktop-source-v1`, retaining server-derived authorship.
The unchanged vendor enum allows legacy Session parsing to retain `shared-...` handles;
Pinned baseline parser tests cover new-hub list/address compatibility; actual installed
old-client and native Desktop qualification remain separate gates. Reserved activation requires
coordinated wrapper/daemon migration and the feature-capable hub before enabling shared
work. No automatic downgrade or post-admission database rollback is permitted.
