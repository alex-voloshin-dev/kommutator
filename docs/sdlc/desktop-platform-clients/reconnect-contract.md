# Bounded hub reconnect contract for independent native environments

Status: proposed architecture amendment; not implemented or qualified.
Date: 2026-12-03 UTC (2026-12-02 America/New_York).

This companion to the [technical design](tech-design.md) closes the *specification*
gap for reasonless host replacement. It does not close native qualification or establish
the cause of historical outages. It serves PRD R7/R9/R10 and plan T03/T06/T09.
Before implementation, incorporate the approved recovery contract into
[DESIGN §19](../../DESIGN.md#19-implementation-decisions-and-open-questions), select the
next local schema/runtime contract versions against the then-current baseline and test
the transitions below. The existing hub protocol and database remain unchanged.

## Observed mechanism and limits

At source baseline `9711c9460fe6af8f6888cfeaaa34d6e9a381a837`:

- [Hub server](../../../packages/hub/src/server.ts) maps `Config.host` to one socket.
  A new hello replaces the mapping and closes the preceding socket with code 1000 and
  reason `host reconnected`. If the displaced socket sends another frame first, the
  server terminates it; the client may receive no reason.
- [HubLink](../../../packages/agentd/src/hub-link.ts) reconnects after close with
  exponential delays from 100 ms to 10 seconds. Successful `onConnect` resets the
  backoff. It currently does not classify close reasons or retain a reconnect budget.
- A request timeout terminates the shared socket. This also makes an ordinary storage
  or network failure indistinguishable from some replacement failures at the close event.

No unchanged-hub observation proves the identity of another daemon after a reasonless
close. A random host suffix reduces accidental collision; snapshot preflight detects
some pre-existing collisions but is not an atomic reservation. The client must therefore
bound retries *without* requiring a collision diagnosis. It must not silently rename the
host or change the authorship/replay context of queued work.

The bound covers participating implementations and one verified local profile. A legacy
daemon, a copied independent profile or deliberately repeated operator resets cannot be
controlled by this profile's limiter. Existing legacy-producer quiescence remains required.

## Decision and proposed constants

Use a persistent finite fast-retry episode followed by a low-rate automatic half-open
state. A known current-generation replacement suspends until explicit local recovery;
generic outage exhaustion does not require a repair command. Normal recovery remains
automatic, at a deliberately lower rate after repeated failures.

| Parameter | Proposed value | Rationale and consequence |
| --- | --- | --- |
| Fast socket attempts per episode | 6, including the first attempt | Finite burst bound even when every close loses its reason; not an empirically tuned availability target |
| Delay before attempts 1–6 | 0; uniform jitter in 5–10, 15–30, 45–90, 120–240, 300–600 seconds | Spreads independent clients without rapid repeated replacement; intervals are measured from preceding terminal failure |
| Existing connect/hello/RPC timeout | Preserve existing 5,000 ms budgets | This design does not extend request deadlines or hook timers |
| Stable connection credit | 10 uninterrupted minutes on the same current socket after hello and completed synchronization | A successful hello or brief synchronization does not replenish retries |
| Stable transport evidence | Existing 20-second ping cadence; matched current-socket pongs with no gap over 40 seconds during the qualifying interval | Transport liveness only; does not claim storage readiness, delivery or hub health |
| Half-open attempts after fast-budget exhaustion | At most one per 60 minutes, measured from the last terminal failure | Maintains automatic recovery after a long ordinary outage while bounding continued reasonless replacement |
| Automatic attempts after reported replacement | 0 until explicit local recovery | Known conflict is not treated as ordinary outage |

These are design defaults to qualify, not measurements or existing behavior. Six
immediate failures consume the episode after at least 485 seconds of retry delays,
assuming an uninterrupted process and timely callbacks; handshake/RPC work can add time.
The last admitted attempt can remain connected indefinitely. Exhaustion enters cooldown
only when another attempt would be required, not by terminating a healthy sixth connection.
Kernel/event-loop delays can postpone any timer; elapsed wall time is not a completion
guarantee. Jitter uses an injected random source in deterministic tests.

Ten minutes of stable operation replenishes the episode to zero consumed attempts once,
while preserving the current connection. The credit is revoked as a candidate on any
transport gap, synchronization failure, current-socket protocol fault, observed replacement
or interruption; a new uninterrupted interval can begin after recovery. No credit is
granted while synchronization is pending, pong evidence is stale, or
the process is restarted. An outage after credit gets a fresh six-attempt episode.
Credit requires at least 30 ordered responses to distinct current-socket pings as well
as the elapsed interval. A delayed pong cannot fill missed observations. The chosen
clock and native suspend/resume behavior must be qualified: elapsed sleep cannot supply
unobserved stable credit; if continuity cannot be established, restart its observation.
Consequently this is a rate bound, not lifetime elimination of all alternating owners:
reasonless competitors can continue at the half-open rate, and collisions separated by
ten minutes of healthy transport can earn further fast episodes. Such conflicts require
operator diagnosis or a future hub-side ownership protocol, not a stronger claim about
this client-only design.

## State machine and single-flight admission

```mermaid
stateDiagram-v2
  [*] --> Load
  Load --> Suspended: Persisted suspension or invalid state
  Load --> Cooldown: Fast budget exhausted
  Load --> Waiting: Valid profile and remaining budget
  Waiting --> Connecting: Reserve attempt durably, then create socket
  Connecting --> Online: Current socket hello and synchronization complete
  Connecting --> Waiting: Terminal failure, attempts remain
  Online --> Waiting: Terminal failure, attempts remain
  Connecting --> Suspended: Current socket reports replacement
  Online --> Suspended: Current socket reports replacement
  Connecting --> Cooldown: Terminal failure, fast budget exhausted
  Online --> Cooldown: Terminal failure, fast budget exhausted
  Cooldown --> Connecting: After one hour, durably reserve one half-open attempt
  Online --> Online: Persist stable-interval credit
  Suspended --> Waiting: Explicit local recovery with revision check
  Cooldown --> Waiting: Explicit local recovery with revision check
  Waiting --> Stopped: Daemon shutdown
  Connecting --> Stopped: Daemon shutdown
  Online --> Stopped: Daemon shutdown
  Suspended --> Stopped: Daemon shutdown
  Cooldown --> Stopped: Daemon shutdown
```

After a valid current-socket hello, authenticated transport remains available to the
existing bounded synchronization requests while the lifecycle phase is `Connecting`.
`Online` adds completed synchronization; it must not be a prerequisite for sending the
very requests that complete synchronization. Keep transport readiness and synchronization
readiness separate in both implementation and status.

The lifetime-lease owner is the only retry scheduler and record writer. At most one
attempt, one retry/cooldown timer and one stable-credit timer exist per profile. New MCP clients,
hooks, queued work, `status`, `whoami`, operation lookup and watcher traffic cannot start
additional attempts, replenish credit or rearm suspension. A connection request while
the scheduler is already waiting shares its state; it does not advance its deadline.

Each attempt has a fresh local UUID, captured socket reference and daemon boot epoch.
Every close, error, timeout, send completion, pong, hello continuation and asynchronous
`onConnect` completion checks all three before changing shared state. A stale callback
may finish its own cleanup, but cannot reject another attempt's waiters, alter capability
or readiness, cancel another timer, debit/credit the budget, schedule reconnect or record
a replacement. Waiters retain the attempt identity as well as request ID.

Retire a failed current attempt exactly once, mark it terminal and cancel its timers
before scheduling a successor. Error and close for the same socket count as one terminal
failure. When intentional local shutdown starts, record the attempt's local disposition
before termination; its resulting close cannot become a replacement diagnosis. Closing
the daemon leaves the already-consumed budget intact. Normal operation never opens a
replacement socket while the preceding socket remains usable.

Only code 1000 with the exact fixed reason `host reconnected`, from a non-retired current
attempt and not caused by this daemon's intentional shutdown, selects
`host-replacement-reported`. The result says what the configured hub reported; it does
not identify the conflicting process or prove malicious activity. Arbitrary remote
strings are neither surfaced nor treated as commands. Other closures select fixed
categories such as `transport-closed`, `request-timeout` or `synchronization-failed`.
They never imply `duplicate-host-proven`.

## Durable budget and restart behavior

Keep one versioned retry record in the daemon's private SQLite state, protected by the
same native lifetime ownership as other writes. Minimum fields:

| Field | Meaning |
| --- | --- |
| format version, revision | Strict parsing and operator CAS |
| profile UUID, normalized hub endpoint fingerprint, exact host ID | Bind the record to the approved configuration; exclude key/token material |
| episode UUID, fast consumed count 0–6, phase | Durable burst budget and fast/cooldown/active/suspended state |
| last reserved attempt UUID and fast/half-open kind | Identifies a consumed reservation, including uncertain crash progress |
| suspension category or null, cooldown marker | Fixed allowlisted local reason; durable cooldown marker survives boot |
| last recovery request UUID and prior revision | Idempotent observation of the latest local recovery command |

This table is a proposed local schema change; allocate its schema number during
implementation. A newly initialized profile seeds the record atomically with its
initialization marker. Migrating an existing profile creates it only inside the explicit
reviewed migration. A record missing from an initialized/current-format profile is
`retry-state-unavailable`, never an invitation to reset the counter. Invalid or failed
reads/writes leave the scheduler offline and expose a fixed diagnostic.

Before constructing a WebSocket, atomically consume the next fast slot or the single
eligible half-open reservation and save the attempt UUID. Only successful durable
completion authorizes socket creation. A crash
after reservation but before connection consumes one attempt; uncertainty reduces
availability, not the bound. A crash after the sixth reservation can therefore leave a
profile in cooldown even if the sixth socket was never created. Do not refund it from the
absence of a response or a guessed process state.

On restart, retain the episode/count/phase/suspension. No wall-clock expiry restores fast
credit; wall-clock rollback/advance, reboot and application restart do not rearm it. With remaining
budget, wait the full delay for the next attempt from the new process's monotonic start.
For an exhausted fast episode, any pending/uncertain half-open reservation, or a loaded
cooldown marker, wait a **full new 60-minute interval** from process start. This intentionally
discards elapsed cooldown credit across restart instead of trusting mutable wall-clock
deadlines. Recorded wall-clock timestamps are display/diagnostic metadata only. On a live
process use monotonic intervals: wall-clock changes do not advance a deadline; a clock
discontinuity or unverified resume restarts the full cooldown. If the platform's monotonic
clock excludes sleep, sleep merely postpones recovery. This may postpone recovery but
cannot turn restart into a faster retry route. Restarts
do not inherit stable-interval credit; it must be observed anew on a live current socket.

Persist credit/reset before treating the next episode as available. If credit persistence
fails, an already-working connection may remain available, but no new attempt is admitted
until durable state is known. If suspension persistence fails, retain in-memory suspension
and stop new attempts. Its previously reserved count still survives restart; an explicit
reason suspension cannot be guaranteed across a failed write, so restart may consume
remaining fast attempts and then the bounded half-open route. Report this persistence
uncertainty distinctly; do not claim a durable manual-only hold when its write failed.

Configuration fingerprint mismatch suspends without applying the old budget to the new
destination or silently granting a new one. Credential repair may keep the same endpoint
and host but still requires explicit recovery when suspended. Changing host identity is
a separate migration/re-registration procedure; this contract does not implement it.

## Local recovery and user-visible behavior

Expose status independently from aggregate health:

- transport connected/disconnected and synchronization pending/ready;
- automatic retry waiting/connecting/cooldown/suspended;
- consumed/maximum attempts, current episode, revision and fixed reason;
- next retry interval when applicable, explicitly approximate;
- existing backlog and unknown operation observations separately.

Example fixed wording for exhaustion: “Reconnect is now limited to one attempt per hour
after six reserved attempts without qualifying stability credit. This does not establish a host-name conflict. Pending
work remains retained. You can inspect the connection and retry locally sooner.” Successful
short-lived connections and frequent graceful restarts can also consume this budget;
do not describe every reservation as a failed connection. Reported
replacement instead states that the hub reported another connection for this host ID and
automatic reconnect is suspended pending local inspection. Do not advise resending
uncertain mutations.

Recovery uses an explicit local operator command or equivalent trusted private setup UI,
not an MCP tool, peer message, hook or automatic service restart. The command previews the
exact profile, host, redacted hub endpoint, suspension and revision. The operator chooses
to resume that configuration after inspection. Apply requires the preview revision and a
fresh request UUID; CAS rejects stale decisions. Repeat of the same UUID/prior revision
returns the retained latest result without rearming again. Older revisions reject even
after the latest recovery record changes. Unknown command outcomes require status/record
inspection, not an automatic fresh UUID.

Recovery creates one new fast episode with count zero and clears suspension/cooldown atomically; the
single scheduler may then make its first attempt. Repeated intentional operator resets
are outside the automatic-attempt bound and are locally audited. Recovery does not rename
the host, select another profile, modify session identity, delete/dispose queue rows,
change replay keys, or initiate a new application send/ack.

Once transport is restored, existing durable outbox synchronization may retry previously
admitted work under its original replay keys and authority. That existing protocol replay
is distinct from issuing a fresh mutation. Unknown observations remain unknown unless
authorized retained evidence changes them; resumed connectivity does not prove acceptance
or recipient read. An owner whose admission already requires a live hub still cannot be
newly registered while transport is suspended. Existing eligible owners retain the
documented local enqueue/lookup behavior; this design does not expand it.

## Availability trade-off and alternatives

The low-rate half-open route preserves recovery without a repair command after ordinary
outages, with up to one hour of additional scheduling delay after the hub returns (plus
existing connection work, or longer after restart/sleep). A half-open failure restarts the
hour; a successful half-open connection remains usable immediately and earns fast credit
only after the same ten-minute stability rule. Status must show this delay; an empty queue
does not make a disconnected profile healthy. Known replacement retains the manual-only
hold. An unknown reason cannot justify silently selecting that hold.

For an unstable episode with no stable credit and no explicit local reset, let `t` be
elapsed seconds since its first attempt, and `N(t)` count all created sockets. A conservative
bound is `N(t) <= 6 + floor(t / 3600)`. During cooldown, successive half-open reservations
are at least 3,600 seconds apart while the episode has no intervening stable credit
(terminal failure happens no earlier than reservation).
Restarts only increase these waits. In any observation interval of length `w`, a conservative
bound allowing stable-credit episodes is `7 * (2 + floor(w / 600)) + floor(w / 3600)`:
allow the carried episode plus a stable interval already partly complete at the window's
start, then at most one further credit per 600 seconds. Each resulting segment carries
at most six fast slots and one half-open allowance; subsequent half-opens cost 3,600
seconds within that segment. These intentionally loose bounds
must be checked by state-machine property tests. They exclude explicit operator resets
and cannot constrain other profiles or legacy clients. No claim of zero continuing
reasonless replacements is made.

Rejected alternatives:

- **Only inspect the close reason:** preserves recovery but misses the observed terminate
  race and cannot bound reasonless mutual replacement.
- **Current unlimited ten-second retries or debt reset on restart:** permit sustained
  replacement at much higher rate and let application restart defeat the bound.
- **Permanent manual suspension for all exhausted retries:** gives a finite lifetime
  episode bound but unnecessarily prevents automatic recovery after ordinary long
  outages. Rejected for the default desktop path; keep it for known replacement only.
- **Suspend every reasonless close immediately:** minimizes replacement but penalizes one
  ordinary connection reset; the finite episode permits transient recovery first.
- **Reset on hello or one successful RPC:** short-lived competitors can keep replenishing.
- **Automatically select another host ID:** changes ownership/routing and pending-work
  semantics without reviewed operator authorization.
- **New hub-side host leases now:** can provide stronger fencing but changes the agreed
  existing-hub scope. Consider separately if unattended recovery and definitive conflict
  detection become simultaneous requirements.

## Deterministic qualification matrix

Use isolated synthetic hub/state fixtures, injected clocks/randomness and retained
evidence before cleanup. Never duplicate a production host ID or interrupt working peers
to reproduce this race. Include real socket cases in addition to state-machine tests.

| Case | Required result |
| --- | --- |
| Two independent profiles, same synthetic host, explicit replacement reason | Displaced current owner suspends without another attempt; correct fixed diagnostic |
| Force displaced-socket message before close handshake | Reasonless termination consumes only its reserved attempt; repeated instability exhausts fast retries at six, then no more than one automatic half-open per hour |
| Close reason, error and timeout race on one socket | One terminal transition; no duplicate retry timers or double decrement |
| Late old socket close/pong/hello/sync/send callback after successor | Current state, waiters, budget and readiness untouched |
| Close during pending synchronization | No success credit; async continuation cannot restore readiness or reset debt |
| Brief successful hello/sync between replacements | Budget is not replenished |
| Ten-minute uninterrupted qualified connection | One persisted credit; transport proof is not reported as storage or delivery proof |
| Sleep, timer stall, missing pong or restart during stable interval | No inherited/false stable credit; start a new qualifying interval |
| Six refused connections with deterministic minimum jitter | Exactly six fast attempts; at least 485 seconds of delay excluding connection work; seventh waits a full hour after terminal failure |
| Long generic outage followed by hub recovery | Automatic half-open restores transport without a repair command; no fast-credit reset until stable interval passes |
| Half-open failure, success, crash and immediate replacement | One reserved attempt; failure/crash retains exhausted phase and full cooldown; no fresh six-attempt burst |
| Crash before/after reservation commit and before/after socket creation | No socket without durable reservation; committed uncertain attempts never refunded |
| Restart repeatedly while waiting, connecting, cooling down or suspended | Debt/phase/suspension preserved; full next delay or full hour reapplied; no automatic restart bypass |
| Wall clock jumps or reboot | No time-based refill; monotonic interval is not carried across boot |
| Missing/corrupt retry record or write failure | No speculative reset or unreserved connection; current online connection may continue if safe |
| Failure persisting explicit-replacement suspension | Immediate in-process stop; restart limited by retained reservations/half-open rate; diagnostic preserves persistence uncertainty |
| Fresh profile initialization races | One persisted host/profile and one retry record; singleton contenders do not reserve independent budgets |
| Local recovery double click, stale CAS, lost reply, replayed UUID | At most one new episode for a committed request; stale/unknown requests do not silently rearm |
| Endpoint/host mismatch after offline config edit | Suspended configuration review; no automatic new identity or budget |
| Confirmed/unknown/blocked mutations across all transitions | Original rows, ownership, replay keys, receipts and CAS unchanged |
| Native Windows plus two WSL distributions with distinct IDs | Independent scheduler/state; restart or suspension in one does not reset or replace another |
| Random event sequences and arbitrary observation windows | Both rate inequalities hold unless an explicit operator reset occurred; stability credit cannot be earned faster than its observation interval |

Passing these cases establishes the bounded reconnect contract for the tested build. It
does not qualify desktop chat authority, native singleton primitives, historical outage
root causes or day-long delivery. Those remain separate gates in the plan.
