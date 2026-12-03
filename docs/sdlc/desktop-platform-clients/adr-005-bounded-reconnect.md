# ADR 005: Durable fast retry budget and automatic low-rate recovery

Status: proposed; implementation and qualification pending.

## Context

Independent native Windows and WSL environments require distinct stable hub host IDs.
The unchanged hub replaces a prior connection using the same ID. A displaced connection
can be terminated before receiving the explicit `host reconnected` reason; ordinary
network, request-timeout and synchronization failures can also close without a useful
reason. The client cannot reliably infer a collision from that absence.

Current HubLink reconnect backoff reaches ten seconds and resets after synchronization.
An arbitrary close must neither cause unlimited rapid mutual replacement nor permanently
disable automatic recovery after an ordinary prolonged outage. Application/daemon restart
must not refill retry credit. Unknown mutation outcomes and replay authority must survive.

## Decision

Adopt the proposed [bounded reconnect contract](reconnect-contract.md): a private durable
budget of six fast socket reservations per unstable episode, followed by at most one
automatic half-open attempt per hour within that episode. A current-generation explicit
replacement report enters a durable manual-recovery hold. Reasonless exhaustion enters
cooldown, not a conflict diagnosis or mandatory repair command.

Ten minutes of qualified current-socket stability replenishes fast credit; successful
hello alone does not. Every attempt is reserved durably before socket creation. Restarts
retain debt and reapply the full next delay or hour instead of trusting a wall-clock
expiry. Epoch/socket/attempt fences isolate stale callbacks and a single scheduler owns
all attempts. Local recovery uses preview, revision/CAS and request UUID, never a peer
message, MCP call or implicit hook action.

The exact constants are proposed policy, not measured optimums. Qualification must prove
the stated bounds, crash/restart behavior, ordinary outage recovery and user-visible
cooldown. This change requires a local schema migration and DESIGN §19 amendment before
implementation; it does not change the existing hub protocol.

## Alternatives considered

- **Only suspend on an explicit reason:** cannot bound the reasonless termination race.
- **Permanent manual hold after any six failures:** bounds the whole episode but breaks
  unattended recovery after generic outages. Rejected as the default; retain manual hold
  only for reported replacement or invalid/unsafe local state.
- **Unlimited retries capped at ten seconds:** preserves availability but permits a high
  sustained replacement rate and needs persistent debt to resist restart bypass.
- **Wall-time token refill or reset on hello:** clock/restart changes or brief competing
  successes can replenish too soon. Rejected.
- **Automatic host rename or fresh profile fallback:** changes identity and pending-work
  routing without a reviewed operator migration. Rejected.
- **Hub-issued exclusive ownership leases:** stronger future alternative, but changes the
  agreed existing-hub scope; needed if definitive conflict prevention and fully automatic
  recovery are both required.

## Consequences

Transient recovery remains quick within the initial budget. After repeated failures,
ordinary recovery can wait up to an additional hour plus connection work, or longer
after reboot/sleep. A continuously unstable reasonless conflict can still repeat at the
bounded half-open rate; the design does not claim elimination or definitive diagnosis.
Stable episodes can earn new fast credit, and explicit operator resets are outside the
automatic bound. Legacy clients and other profiles cannot be constrained locally.

Status must distinguish cooldown, reported replacement and unknown operation outcomes.
Reconnection may resume existing protocol replay with the original keys but never creates
a new send/ack, clears unknown outcomes, renames a host, disposes rows or marks receipts.
Native application identity, singleton and lifecycle qualification remain separate gates.
