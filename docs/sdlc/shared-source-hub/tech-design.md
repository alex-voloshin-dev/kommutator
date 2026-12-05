---
type: tech-design
feature: shared-source-hub
status: draft
review_decision: proceed
date: 2026-12-04
decisions:
  - "D1: Dedicated shared upsert uses the existing global registration replay namespace and authenticated host authority."
  - "D2: Capability negotiation fences shared-owner operations while preserving ordinary peer visibility and addressing."
  - "D3: Schema 9 adds immutable scope and kind; public registered projections retain shared labels and handles."
components:
  - Protocol schemas and registered results
  - Hub session admission and ownership checks
  - Hub migration and registration journal
  - WebSocket notification delivery
risks:
  - "Feature advertisement is not grant authorization; local admission remains deferred and the active daemon must not advertise shared support."
  - "Legacy parsers discard unknown fields; preserve the shared- prefix and verify actual legacy parsing."
  - "Replay snapshots predate scope fields; interpret only absent ordinary scope as session and reject cross-branch replay."
---

# N10 hub wire contract amendment

This fills the missing dedicated hub method contract in the approved
[parent design §8](../desktop-platform-clients/tech-design.md#8-compatibility-and-contract-migration)
and [plan N10](../desktop-platform-clients/plan.md#n10--hub-shared-source-scope-and-legacy-interoperability).
The parent [PRD](../desktop-platform-clients/prd.md) was machine-loaded as `ready: true`.
No separate child PRD is needed: this implements the hub portions of G1/G6/G7 and
A1/A2/A7/A9. G2–G5 and native installation/grant qualification remain parent tasks.
Independent and external design reviews approved this contract. Source implementation
and its qualification limits are recorded in [implementation](implementation.md). [ADR 001](adr-001-dedicated-shared-admission.md) records the alternatives.

## Authority and negotiation

The existing authenticated WebSocket and `hello.host` remain the authority boundary.
The hub trusts the daemon to perform local grant admission; it does not receive grant keys,
proofs, profile IDs or source UUIDs. Negotiation proves compatibility, not user consent or
authorization. Shared-key group trust and host-derived session ownership do not change.

`hello` accepts optional `capabilities: string[]`, at most 32 entries, each 1–64 characters.
The hub advertises `shared-desktop-source-v1` only after the complete contract here works.
Shared support is negotiated for this connection when its hello has protocol version 1
and offers that feature. Repeated same-host hello replaces that connection's negotiated
capabilities; reconnect requires negotiation again. Different-host rebinding still fails.
Unrecognized capabilities do not confer support. Ordinary legacy protocol behavior remains.
The current agentd does not offer this feature; runtime contract 4 and local schema 6 remain.
Future shared admission must observe the hub response feature before queuing shared work;
an old hub produces the fixed local `shared-hub-incompatible` pending condition, never a
generic fallback. That local behavior is N12, not delivered by N10.

## Dedicated method

`session.shared.upsert` is agentd → hub only. Both the outer object and each nested session
object are strict. The three operations are:

| Operation | Required fields | Optional fields |
| --- | --- | --- |
| register | `op: register`, `reg_id`, `session: {host, name, vendor: other, identity_scope: shared-source, source_kind: claude-desktop, project_key, wake: off, capability: none}` | Inside session, `role`, `status_line`, `state` (defaults to active) |
| update | `op: update`, `session: {id}` | Inside session, `name`, `role`, `status_line` |
| reincarnate | `op: reincarnate`, `reg_id`, `session: {id, host, identity_scope: shared-source, source_kind: claude-desktop}` | None |

`reg_id` retains the existing 8–64 character schema; the future daemon persists fresh UUIDs.
`id`, host, role, status and state use existing schemas. `name` is existing `Ident` with
nonempty `shared-` suffix. `project_key` follows experimental `ExplicitProject`: 1–300
characters, trimmed, no C0/DEL controls; registration also checks the existing 120-character
project-topic limit before writing. No normalization is invented at the hub. Project selection
and normalized meaning belong to the future local setup authority.

Registration forbids client IDs, incarnation, handle, cwd and vendor_session_id. Scope/kind,
vendor, project and delivery settings cannot be updated; even identical assertions in an
update are rejected. Reincarnation uses stored immutable identity and settings, advances
incarnation once and reactivates under the existing semantics. Name collision allocation
retains the prefix including after retirement/reincarnation. The response is
`{session: RegisteredSharedSession, replayed: boolean}` with the assigned id and handle.

Existing `session.upsert` stays the ordinary branch. Before its stripping parsers can lose
unknown keys, scope/kind assertions must be rejected: non-session identity_scope or any
source_kind is invalid. An explicit `identity_scope: session` on ordinary reincarnation
may be stripped for compatibility with new registered results; ordinary register/update
remain strict and need no new scope argument. Generic/IPC registration schemas must reject
shared-scope assertions rather than silently register ordinary identity. No local shared
binding or new active IPC handler is introduced.

## Replay and immutable storage

Both methods use the same `session_registrations.reg_id` namespace and retired-operation
fences. There is no second key namespace. Before returning a stored replay, authorize its
host, compare the persisted row's scope against the method branch, compare operation and
reincarnation target, and validate the journal snapshot's scope agrees with its row.
Cross-branch reuse fails with conflict; it must not create another identity or expose the
other branch's snapshot. Cross-host reuse remains unauthorized. A same-branch replay
returns its original snapshot, even after rename, gone or later reincarnation, without
changing current data. Ordinary historical snapshots without scope mean `session` only.
Existing replay semantics do not fingerprint mutable registration input; changing supplied
name/project with the same key cannot change the original result or stored row.

Schema 9 adds `identity_scope` (default session, session/shared-source only) and nullable
`source_kind` to sessions. Existing rows migrate to session/null. Shared rows require
claude-desktop/other, prefixed name/handle, nonempty explicit project, absent cwd/vendor ID,
wake off and capability none. Scope/kind cannot change after insertion. Validate these
invariants on admission/projection and constrain storage; preserve existing rows' permissive
ordinary meanings. Migration is one transaction from supported 5/6/7/8; retain schema-5
retired-operation migration and add schema-8 indexes only when absent in the old version.
Do not rewrite messages, memberships, journal snapshots, sequence counters or CAS history.
Use `VACUUM INTO` for the operator backup before upgrade; exercise backup and supported
migrations in tests. No automatic rollback or downgrade after schema 9 admission.

## All shared-owner operations

After normal host ownership checks, the common `requireSession` boundary requires the
feature for a shared caller. This covers session.shared.upsert update/reincarnate,
heartbeat, gone, list, message.send, inbox.list, message.read, receipt.mark, watch.poll,
topic.join/leave/list, board.get/put/history and deliveries.resync.page. Dedicated register
checks negotiation separately. Generic upsert rejects a shared target even when negotiated.
`deliveries.resync` authorizes every supplied session before emitting any notification;
one unnegotiated shared owner fails the entire request without partial output. It does not
silently skip shared IDs. A missing feature returns pending (-32010) with fixed text
`shared-hub-incompatible`; malformed schemas remain invalid params, scope mismatches conflict.

Shared recipients keep normal durable delivery capture and sequence allocation. Live
`deliver` notifications for a shared recipient are withheld from a connection without the
feature, with no read/ack transition. The send result still reports durable acceptance;
later negotiated resync recovers unread work. This requires the production WebSocket
subscriber and conformance subscriber to use the same recipient-scope eligibility rule.

Ordinary callers may list shared rows, send to their handles, and read ordinary deliveries
whose sender is shared. Feature checks apply to the acting/recipient owner, never to the
sender of a message being read or every row in a list. No row hiding or fleet upgrade error.
Common receipt state is marked only through existing read/ack rules; shared wake remains off
even for human force wake. Membership, derived authorship, transaction sequences, message
replay and board CAS continue through existing handlers.

## Registered projections and compatibility

Leave ordinary input `Session` unchanged. Add a registered-result union whose ordinary
branch accepts absent identity_scope (legacy snapshot) or session, rejects source_kind,
and whose shared branch requires both literal labels, existing shared field restrictions,
assigned id and handle equal to `name@host`. Shared parsing must not fall through to an
ordinary branch that strips the discriminator. All new hub session results/list rows include
scope; journal replay normalizes only missing ordinary scope. Update RegisteredSession and
the shared upsert result without importing the experimental module cyclically. Reuse the
same shared field definitions in the experimental candidate and active result to avoid drift.

Qualified clients retain scope/kind through RegisteredSession, list and whoami parsing.
The active daemon remains ordinary-only: its generic session/IPC path cannot claim shared
scope, its stored ordinary identity is unchanged, and it does not negotiate this feature.
Any necessary narrow parser rejection/preservation edits must be identified separately;
there is no grant catalog or shared daemon owner in this increment.

Pin the baseline Session/RegisteredSession/list schemas from c794b72 in compatibility
fixtures and run them against actual new hub results. Assert shared handles survive parsing
and remain addressable by ordinary clients; this establishes parser/wire compatibility,
not complete old-daemon or native Desktop qualification. Dashboard rows carry immutable
scope/kind and a fixed shared label independent of mutable role/status; do not infer scope
from the prefix for historical ordinary rows.

## Verification and remaining gates

Behavior tests cover strict invalid combinations, both directions of cross-branch replay,
cross-host attempts, immutable project/scope/kind, prefix removal/collisions, negotiation
absence/removal/reconnect, lifecycle and all owner method boundaries, notification recovery,
ordinary-to-shared and shared-to-ordinary traffic, receipts, membership and board CAS.
Migration tests include each supported version, historical journal replay, backup reopening
and transaction rollback on migration failure. Run pinned-toolchain build, typecheck, tests
in order. Independent review/security/QA follow implementation. Native grant admission,
real Desktop two-chat acceptance, release packaging, day-long delivery, subnet deny and hub
reboot remain open. No deployment, services, profile mutation or support claim is authorized.
