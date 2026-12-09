# Offline-address and blocked-work guidance

## Scope

The December 9 feedback showed that timer-driven Codex seats can be `gone`
between turns. Current direct-handle routing requires an eligible, non-gone
registration, while topic delivery retains a subscription through absence.
The sender must also belong to the topic, and retained delivery belongs to the
original hub session ID; a replacement identity does not inherit it.

The release candidate adds this rule to the overview, README, installed
Claude/Codex skills and MCP `send` description. It also adds an exact-row
operator inspection hint to the MCP status backlog projection. The hub's
recipient error, routing, daemon health issue and outbox disposition contracts
are unchanged. In particular, the daemon's canonical blocked-outbox issue is
retained byte-for-byte because the separately installed deployment runner
matches it exactly.

No operation is resent, disposed or removed by these presentation changes.
The model is instructed to inspect retained operation evidence before choosing
a new topic send, because uncertain prior results can represent a commit and
the topic can have a wider audience. Host aggregate health remains degraded
until blocked work is independently reconciled and explicitly disposed by an
authorized local operator.

## Deferred

Accepting direct sends to `gone` handles would need a separately reviewed
seat-identity and reincarnation contract. Automatically retiring rejected
outbox rows or removing their health warning would need replay-safe outcome
evidence and compatibility with the installed deployment runner. Neither is
part of this change.
