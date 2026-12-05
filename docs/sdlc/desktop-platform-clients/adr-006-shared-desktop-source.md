# ADR 006: Explicit shared Windows Claude Desktop source

Status: proposed; implementation authorized by the December 4 scope amendment.
Independent design review and external technical review approved the amendment.
Native qualification remains pending.

## Context

The user-reported probe observed one MCP instance across Code and Chat conversations.
It did not establish per-chat authority. The user explicitly chose a shared source for
Windows Claude Desktop while retaining separate identities for native Windows/macOS
Claude CLI and Codex CLI. This supersedes ADR003's Desktop exclusion for this selected
mode only. Windows and WSL still own independent profiles, daemons and host identities.

## Decision

Provide a separately selected `claude-desktop-shared` integration. Private setup requires
explicit opt-in disclosing one common identity, role, project, topics, inbox, receipts and
retained operation history for all chats/modes with access to the extension. Ordinary CLI
registration failure never enters this mode. No per-chat attribution or targeted wake is
claimed. Initial shared delivery is explicit pull only, capability none and wake off.

The daemon owns a persistent source catalog with immutable random source UUID, profile and
explicit project. A private integration key and connection-bound challenge authenticate
local access after native peer PID/birth checks. The source ID is not a bearer credential;
the key is not exposed to model tools. Catalog state/epoch is authoritative, including
crash recovery and revocation; the credential file cannot enable a source by itself.
Current-user OS isolation remains the threat boundary, not hostile same-account isolation.

Keep source lifetime and operation ownership independent of a wrapper/chat PID or grant
rotation. Bind each IPC peer to a current grant epoch and live process; all authorized
peers address the same source. Closing a chat/connection does not retire it. A source
project change creates a new source and cannot retarget old work. Explicit re-enable of
the same source/project can inspect its retained common outcomes after rotating credentials.

Revocation denies future admissions and fences old clients; it does not cancel admitted
work. Prior outbox entries retain authorization, source identity and replay keys and may
complete. The operator preview must disclose this, and separate exact-row disposition is
required for any further queue action. No silent deletion, new replay key or inference that
unknown means undelivered is permitted. Source retirement retains operator-visible history
without transferring it to another source/project. The replayable gone transition stops live
notifications/direct addressing, but preserves topic subscriptions and delivery capture.
Revoked backlog can be read after explicit re-enable; retired sources may still accumulate
topic deliveries. No automatic unsubscribe or pruning is claimed.

Add public immutable `identity_scope` (`session` or `shared-source`) and
`source_kind: claude-desktop`, feature-negotiated by `shared-desktop-source-v1`. Retain
wire `vendor: other` exclusively for this dedicated authenticated branch, never generic
admission or failed CLI fallback. Enforce a `shared-` name/handle prefix so legacy listings
remain recognizable even when their parsers discard new metadata. Qualified clients render
the immutable shared scope and source kind independently of editable status. An old hub leaves shared
mode pending rather than accepting an unlabeled generic session. A coordinated update
keeps the existing hub deployment and network boundary. Reserve next local contract5,
daemon schema7 and hub schema9 against the current4/6/8 baseline; reverify allocations
before implementation. Keep existing CLI owner/operation semantics unchanged.

The detailed manifest, challenge, lifecycle, race, observation and migration contracts are
in [design section 6](tech-design.md#6-conversation-authority-and-explicit-shared-desktop-authority)
and [section 8](tech-design.md#8-compatibility-and-contract-migration). Record them in
DESIGN §19 and reconcile executable schemas/PROTOCOL before implementation.

## Alternatives considered

- **Wait for trusted per-chat metadata:** retains stronger isolation, but does not provide
  the explicitly accepted common-source use case. Retained for any future per-chat Desktop
  mode, not required for this distinct mode.
- **Use generic `other` admission, raw CLI management or one fake conversation ID:** little
  code, but bypasses admission checks and conceals shared attribution. Rejected. The selected
  design only reuses the wire vendor value with dedicated authenticated authority and
  mandatory scope/kind; it does not reuse generic admission.
- **Add a new public vendor enum:** more specific at the vendor field, but existing fleet
  parsers reject lists containing it. Immutable scope/kind and enforced shared handles
  supply the distinction without this unnecessary fleet-wide discovery interruption.
- **Require a different daemon for Desktop:** isolates state but violates the intended
  same-environment daemon sharing and duplicates runtime/upgrade management. Rejected.
- **One source per MCP process:** matches the observed process but loses history/identity
  on restart and can split when the host starts another process. Rejected.
- **Put a user-chosen source ID/key in every model call:** easy to wire, but exposes bearer
  authority and permits accidental selection of another profile. Rejected; the configured
  wrapper and daemon resolve scope outside the tool schema.
- **Revoke by deleting pending work:** falsely treats revocation as proof of non-commit,
  destroys evidence and breaks replay safety. Rejected.
- **Revoke by quarantining all admitted work automatically:** can be useful for a later
  cancellation product, but changes existing admission/replay commitments and still cannot
  recall in-flight commits. First scope uses explicitly disclosed access revocation and
  independent exact-row disposition instead.

## Consequences

Shared chats can rename the same source, change common subscriptions and mark messages
read for everyone using it. This is intentional and visible; it cannot be represented as
private chat mailboxes. Local grant compromise affects that common source until revoked;
OS-account compromise remains outside the stated boundary. CLI per-conversation protection
and cross-profile/OS-user checks remain required.

The work now includes a hub metadata migration and a dedicated shared IPC/operation-owner
branch. It cannot ship as a client-only label over the old hub. Legacy session lists remain
parseable with the existing vendor enum and explicit shared handle; qualified clients retain
and show the additional scope/kind. Actual old-parser interoperability must be tested.
Old local wrappers must upgrade for the new runtime contract. Each released cell still
needs actual native tests; a source design or primitive-only CI is not native qualification.
