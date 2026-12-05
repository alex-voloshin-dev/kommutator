---
type: tech-design
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-04
decisions:
  - "D1: One lazily started daemon per native environment, user and profile; Windows and WSL remain independent."
  - "D2: A narrow prebuilt Node-API platform layer supplies native ownership, private IPC and filesystem primitives."
  - "D3: CLI admission requires qualified conversation and project authority; explicit Windows Desktop shared-source admission is a separate contract."
  - "D4: Immutable bundled runtimes are staged separately from explicit, journaled shared-runtime activation."
  - "D5: Persist bounded fast retries and slow automatic half-open recovery; only reported replacement requires local recovery."
  - "D6: Windows Claude Desktop may opt into one source per profile, authenticated locally and visibly shared across all chats using that extension."
components:
  - PlatformServices
  - ProfileResolver
  - RuntimeProvisioner and ActivationCoordinator
  - DaemonLifecycle and local IPC transport
  - ConversationAuthorityAdapter and pinned client pool
  - SharedDesktopSourceCatalog and grant-bound IPC clients
  - PrivateSetup and diagnostic projection
risks:
  - "CLI authority failures never enter shared mode; Desktop sharing requires explicit opt-in and cannot promise per-chat privacy or attribution."
  - "Native code expands the trusted surface; keep OS primitives narrow, unprivileged, bounded and independently reviewed."
  - "Old clients ignore new lifecycle leases; require exclusive endpoint ownership, schema fencing and coordinated migration."
  - "Disk stalls can exceed user-space deadlines; preserve uncertainty and do not force a second writer."
  - "Actual OS signing, GUI launch and privacy behavior remain unqualified until native acceptance."
  - "Reasonless duplicate-host closure requires a reviewed bounded-reconnect policy before concurrent native qualification."
---

# Native CLI and shared Desktop client architecture

## 1. Scope, evidence and decisions

This design consumes the reviewed [PRD](prd.md) and [research](research-brief.md).
The user authorized implementation of native Windows/macOS Claude CLI and Codex CLI,
and explicit Windows Claude Desktop shared-source mode on December 4. Windows and WSL
remain independent. This document specifies contracts, not successful native qualification.
Existing hub deployment, port 8787, shared-key authentication and single-subnet exposure
remain unchanged; shared-source metadata requires the coordinated compatible hub update
described in section 8, not a new native hub or an unannounced wire change.

The implementation baseline is the current TypeScript daemon/MCP architecture. In
particular, [bootstrap.mjs](../../../plugins/runtime/bootstrap.mjs) already verifies and
copies immutable runtime payloads outside vendor caches. Extend that mechanism, not a
second competing installer. Native Windows ownership and secure IPC are not implemented
by the existing named-pipe placeholder in [paths.ts](../../../packages/agentd/src/paths.ts).

The decisions and genuine alternatives are recorded in
[D1](adr-001-environment-and-lifecycle.md), [D2](adr-002-native-platform-services.md),
[D3](adr-003-desktop-authority.md), [D4](adr-004-runtime-provisioning.md) and
[D5](adr-005-bounded-reconnect.md) and [D6](adr-006-shared-desktop-source.md). The next-stage [feasibility record](native-feasibility.md)
separates actual native inventory/installer preparation from unexecuted application probes.
First engineering cells are Claude CLI and Codex CLI on macOS ARM64 and Windows x64,
plus Windows x64 Claude Desktop shared-source mode; minimum OS/app versions remain
qualification outputs. ChatGPT/Codex desktop and macOS Claude Desktop are later cells. Intel Mac and Windows ARM64 are not included by implication.

## 2. Components and trust boundaries

```mermaid
flowchart TB
  subgraph E["One environment / OS user / profile"]
    A["Claude or OpenAI desktop application"] -->|"MCP stdio"| M["Vendor wrapper + authority adapter"]
    M -->|"Pinned ipc.hello and requests"| D["Shared agentd"]
    M --> P["Profile resolver / verified runtime launcher"]
    P --> L["OS-held lifetime lease"]
    D --> L
    D --> N["Narrow native PlatformServices"]
    D --> DB[("Private state.db / retained work")]
    P --> R["Immutable runtimes + activation journal"]
    S["Private setup / operator management"] --> P
  end
  D <-->|"Existing authenticated hub protocol"| H["Existing hub"]
  W["Independent WSL daemon and state"] <-->|"Separate connection"| H
```

| Component / proposed location | Responsibility | Must not do |
| --- | --- | --- |
| `packages/platform/` | Typed OS primitives and packaged native addon | Resolve chats, hold hub credentials or decide replay |
| agentd profile/lifecycle modules | Canonical profile, leases, startup/readiness and shutdown | Infer owner death from a timeout |
| `plugins/runtime/` provisioner | Verify/stage immutable payload, read selected runtime | Silently replace an active daemon |
| CLI conversation authority module | Exact vendor evidence into a conversation-pinned client | Fall back to shared identity on missing or conflicting facts |
| Shared Desktop source catalog/adapter | Explicit profile source, local grants, source lifetime and operation ownership | Claim chat attribution or expose management/provisioning through model tools |
| `packages/agentd/src/adapters/` | Vendor-specific capability and lifecycle interpretation | Move vendor semantics into the hub |
| existing private setup | Human credential entry and configuration validation | Put a key into MCP arguments or model output |

OS account isolation is the local security boundary. A malicious process running with
the same account and full access to its private files is outside this design's security
guarantee. OS peer identity still does not establish chat identity. Hosted/cloud MCP,
privileged services, UI automation and desktop wake are outside this design.

## 3. Profile and environment identity

`ProfileScope` is `(environment, OS principal, canonical profile directory)`; the physical
hostname is presentation, not authority. Environment means the actual MCP/daemon execution
OS and distribution, not GUI location or terminal preference. A Windows GUI running its
qualified MCP integration inside WSL uses that WSL environment only; this does not
authorize cross-environment discovery. Windows uses the user's SID, POSIX the numeric
UID. A private descriptor binds a generated profile UUID to the verified directory's
native identity and platform. It is not a chat credential and never selects hub authorship.
First creation serializes on a fixed private bootstrap lock identified by the verified
canonical directory, before a UUID exists. Publish the descriptor with create-if-absent;
losing installers reread and validate the winner instead of minting a second scope.

Keep existing POSIX default state at `~/.kommutator`; do not silently migrate established
identities. A fresh Windows default uses `%LOCALAPPDATA%/Kommutator/default`. Explicit
profiles must resolve to private local native storage. Resolve the complete directory
chain through verified handles and reject unsafe ownership, reparse/symlink substitutions,
network filesystems and known cross-environment mounts. Windows rejects WSL UNC paths;
WSL rejects Windows/DrvFs/shared-state locations. Do not claim containment against a
hostile administrator or same-account actor deliberately sharing arbitrary mounts.

Each WSL distribution owns its Linux profile; no daemon discovery through `wsl.exe`,
Windows executables, a host TCP port, or another distribution is permitted. Independent
Windows/WSL instances connect to the same hub using **distinct stable `Config.host` values**.
This is required: the [hub](../../../packages/hub/src/server.ts) retains one WebSocket per
host value and closes a preceding connection with `host reconnected`. A shared physical
hostname or display prefix is allowed, a shared hub host ID is not.

Fresh profiles generate and persist once an Ident-compatible host ID: a normalized prefix
of at most 30 characters, a hyphen and 32 lowercase hexadecimal characters from 128 random
bits. Custom prefixes cannot remove that suffix. Initialization contenders reuse the
winning persisted value. Before the first WebSocket, authenticated `/api/snapshot`
preflight rejects a known host collision; hub unavailability leaves first setup pending.
The unchanged hub provides no atomic reservation, so this check has a TOCTOU window and
random uniqueness is not a reservation guarantee. Fresh setup never imports another
environment's config/database. Existing conflicting configurations require explicit local
operator host reassignment with reviewed session re-registration consequences; do not
automatically rename or replay pending work under a different host identity.

On an unexpected `host reconnected` close of the current active WebSocket generation,
suspend automatic reconnect and surface a host-identity conflict. Ignore stale close
callbacks from this daemon's own superseded connection generation, which are not evidence
of another daemon. Recovery requires identifying the conflicting owner/configuration; do
not enter a mutual reconnect/disconnect loop. Separate profile UUIDs and host IDs still
cannot substitute for verified conversation identity.

Reasonless replacement is an explicit qualification gate: the existing
hub can terminate a displaced socket on an in-flight message before its close handshake
completes. Therefore the reason-based rule does not establish complete collision
detection or eliminate every reconnect loop. The proposed [bounded reconnect contract](reconnect-contract.md)
specifies persistent retry reservations, six fast attempts followed by hourly automatic
half-open recovery, current-generation fences and explicit local recovery for reported
replacement. Its constants and availability trade-off require review and deterministic/native
qualification; implementation is pending. Until that gate passes, do not claim general
duplicate-host recovery. Never diagnose a generic transport
closure as proof of a host collision or resend retained operations.

Endpoint names are derived from the canonical profile identity and principal, never a
model argument, username alone or arbitrary endpoint override. Keep the existing default
Unix socket when adopting an existing profile. A fresh Windows pipe uses a bounded hash
of the SID and profile identity. No automatic alternate endpoint is allowed on collision.
Long Unix paths fail with an actionable profile-path error rather than switch to TCP.

## 4. Native platform boundary

Ship a prebuilt, unprivileged C/C++ Node-API addon alongside pinned Node 26.13.0. End users
do not build it. Use public stable Node-API only, without private Node/V8 or libuv internals;
pin and qualify the complete runtime even where Node-API offers ABI stability.
[Node-API documentation](https://nodejs.org/api/n-api.html).

The TypeScript facade exposes typed results, not arbitrary syscalls or shell commands:

| Interface | Result / invariant |
| --- | --- |
| `profile.openVerified(...)` | Opaque directory identity, principal and canonical scope |
| `lease.tryAcquire(profile, purpose)` | Held lease, busy, or unsafe; release never deletes the lock inode |
| `process.openIdentity(pid)` | Opaque process evidence, tagged exact birth, principal, alive/exited/unknown |
| `process.recheck(evidence)` | Recheck the same process; denied/unavailable is unknown |
| `ipc.listen/connect(scope)` | Bounded byte stream with verified OS peer evidence |
| `files.readPrivate/replaceCAS(...)` | Bounded verified file access and revision-checked publication |
| `launch(verifiedRuntime, fixedCommand)` | Native child launch with selected handle/environment inheritance |

No raw native handle, unrestricted path or caller-selected command crosses the public
MCP surface. Native completion queues are bounded and callbacks cancelled/fenced on
connection or runtime closure. The addon has no independent persistent broker process;
otherwise a proxy's PID would replace the actual transport peer and require a new
delegated-authority contract.

### Windows

The daemon holds an exclusive nonblocking lock on a persistent private lock file for
its whole lifetime. The file is not removed, renamed or replaced during normal recovery.
Use verified handles with `LockFileEx`; a crash releases OS ownership, not a promise of
instant reacquisition. Busy or denied is a bounded failure, never permission to unlink.
[LockFileEx](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-lockfileex).

The native pipe listener creates its first instance with `FILE_FLAG_FIRST_PIPE_INSTANCE`,
explicit protected user-SID DACL and `PIPE_REJECT_REMOTE_CLIENTS`. Additional instances
serve concurrent MCP connections without the FIRST flag. Retain a server handle throughout
listener lifetime; `nMaxInstances=1` would incorrectly exclude concurrent clients. Restrict
client rights explicitly: generic write permissions can also permit creating pipe instances.
Do not use default pipe security. The scope is user/profile rather than logon session;
fast-user-switch/RDP behavior needs qualification, while remote pipe access is rejected.
[CreateNamedPipeW](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-createnamedpipew),
[pipe access control](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights).

Observe client/server PID through the pipe APIs and open the process using limited query
and synchronization rights. Read creation FILETIME as an exact string, not a JavaScript
number, and retain the process handle for rechecks. A reused PID cannot replace that handle's
owner. Failure to open/query a process is unknown, not gone. Transport PID must agree with
the calling shim/hook's own declared PID; vendor owner evidence is checked separately.
[peer PID](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientprocessid),
[process times](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes).

Private files require protected directory/file ACLs and verified owner, file identity and
parent chain. `FILE_FLAG_OPEN_REPARSE_POINT` alone does not validate all parents. Write a
private temporary file, flush, verify the expected revision under the writer lease, then
replace with native semantics and revalidate. Existing insecure ACLs are rejected, not
assumed repaired by replacement. NTFS crash/locked-file behavior is a qualification gate;
do not translate POSIX directory-fsync guarantees literally.
[CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew),
[ReplaceFile](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilea).

Launch the selected absolute executable using native structured arguments, restricted
inherited handles and an allowlisted environment; no shell or WSL fallback. Never rely
on ambiguous executable parsing from a command string.
[CreateProcessW](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw).
Check inherited job membership using `IsProcessInJob`: detached/new-process-group flags
alone do not prove survival after the application exits. Where required, request
`CREATE_BREAKAWAY_FROM_JOB` only when the existing job policy permits it; never alter
that policy or use WMI/another broker to evade it. If independent launch is forbidden,
the cell fails qualification or requires a separately reviewed explicit per-user service/
installer route. No such service is introduced here. Native GUI acceptance must close
the launching app, observe its MCP exit and prove the shared daemon still serves another
app. [Windows job objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects),
[creation flags](https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags).

### macOS and existing Linux/WSL

Use a private Unix socket and held `flock` lease on a persistent lock inode, acquired before
mutable state opens. Native peer credentials and PID evidence supplement socket mode 0600.
On macOS the addon owns the accepted socket and exposes bounded byte-stream callbacks,
so peer evidence is obtained from its own descriptor, never private `Socket._handle.fd`.
JSON framing stays in TypeScript. Existing Linux/WSL Node transport remains a separate
adapter until a separately qualified change adopts the new native transport there.
For macOS use `proc_pidinfo(PROC_PIDTBSDINFO)` start seconds/microseconds with
`kern.bootsessionuuid` in a tagged exact-birth format. This replaces whole-second `ps`
evidence only through the compatibility migration below, never by guessing equivalence.
[Apple process fields](https://github.com/apple/darwin-xnu/blob/main/bsd/sys/proc_info.h),
[Apple boot-session source](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/kern_sysctl.c).

Linux/WSL retain exact `/proc` boot/start-tick birth. Native additions must preserve Linux
CLI behavior and hook budgets; they do not assert newly verified kernel peer PIDs for the
unchanged Linux transport. Descriptor-relative private-file operations verify parent
ownership and reject unsafe links. The native runtime is not a privileged service.

## 5. Startup, singleton ownership and shutdown

One **state-writing daemon** may exist per scope; temporary losing launch candidates are
allowed. A PID file is diagnostic only. Participating new binaries require the lifetime
lease **and** exclusive endpoint ownership before opening SQLite. These primitives do not
fence arbitrary legacy binaries: an old stale-path recovery contender can pass its probe,
pause, and later unlink a new listener's socket. Legacy migration therefore requires the
persistent producer quiescence in §8 before target startup. Startup does not acquire the
update lock while holding lifetime ownership, avoiding a reverse-order dependency.

```mermaid
sequenceDiagram
  participant C as MCP clients
  participant P as Profile/runtime launcher
  participant D as Candidate daemon
  participant O as Existing daemon
  C->>P: Resolve scope and selected verified runtime
  P->>O: Connect and inspect compatibility
  alt Compatible live daemon
    O-->>C: Ready for identity binding
  else Listener absent and no blocked activation
    P->>D: Spawn once using absolute runtime
    D->>D: Acquire lifetime lease
    D->>D: Bind exclusive endpoint, then open state
    D-->>C: Local readiness, then ipc.hello
  else Busy, denied, incompatible or uncertain
    P-->>C: Bounded diagnostic; no replacement
  end
```

The ordinary connection/hello deadline remains 5,000 ms, using one monotonic budget and
at most one spawn per client attempt. Runtime extraction/verification and private human
setup are distinct states outside that connection budget; neither occurs in a hook.
Provisioning permits one staged candidate per invoking wrapper, a 60-second user-visible
deadline and cancellation before activation. A blocked kernel operation may outlive the
deadline: timeout stops subsequent publication/admission and reports uncertainty; it does
not prove cancellation of an already issued filesystem operation or owner exit.

No application RPC is retried by startup. After connection, `ipc.hello` pins a verified
caller; incompatible or unavailable registration is not a signal to restart the daemon.
Local-ready, hub-connected and caller-bound are separate states. Reuse the existing
bounded lookup path for a previously established owner; do not require a hub-dependent
whoami merely to preserve tracked local admission.

On normal shutdown stop accepting new local work, retain admitted operations, close
connections and the database, then release lifetime ownership last. Do not require old
blocked outbox rows to disappear. After a crash, a new contender must reacquire ownership
and validate the journal/state. No timeout, missing PID file or socket close proves death.
Retain the existing idle-exit policy; another application's live sessions prevent idle exit.
Startup-at-login, launchd socket activation and a Windows service are deferred alternatives.

## 6. Conversation authority and explicit shared Desktop authority

The installed integration selects one of two non-interchangeable authority modes. This is
private setup configuration, never a model tool argument, client-name guess, failure
fallback or ordinary `set_status` field. Native process ownership and private IPC remain
required in both modes. Current per-conversation CLI contracts are not weakened.

| Integration | Admission contract | Initial disposition |
| --- | --- | --- |
| Windows/macOS Claude CLI | Owner-scoped hook generation, exact process birth and current conversation context | Implement native package; qualify two CLI conversations and resume/clear separately |
| Windows/macOS Codex CLI | Matching per-call root metadata, trusted context bootstrap, exact shim/owner evidence and fork rejection | Implement native package; retain one pinned connection per root |
| Windows Claude Desktop shared extension | Explicit local source grant for one installation/profile; every chat/mode with extension access acts as that source | Implement D6; common state is expected, never advertised as per-chat isolation |
| Unqualified per-chat Desktop, hosted/cloud and other surfaces | No qualified local authority | Diagnostic-only; no implicit shared fallback |

### 6.1 CLI conversation mode

`ConversationAuthorityAdapter` resolves vendor facts and a pinned client only after the
existing Claude/Codex owner, process birth, generation, lifecycle and project checks pass.
Environment IDs can be stale bootstrap hints; MCP clientInfo, transport session, cwd,
parent PID and model arguments do not independently establish a conversation. CLI tools
cannot request shared mode. A closed transport does not by itself end a conversation.
Existing retirement/predecessor/retained-operation fences remain in force. Exact native
vendor interaction, including resume/clear, is a release gate.

### 6.2 Explicit shared source and project

A private local setup/operator flow enables `claude-desktop-shared` and explains the common
name, role, project, subscriptions, inbox, receipts and operation history. It discloses
that any chat or Code surface receiving the same extension can act as that source; there
is no claim to restrict the grant to the Chat tab. A user-visible shared label accompanies
identity results, session lists and dashboard rows. The backend binds a **source**, not a
conversation. Source selection is fixed in the installed wrapper's protected configuration.

The daemon's migrated SQLite catalog is the sole authority. At most 128 retained source
rows are allowed per profile; exhaustion refuses creation rather than pruning history.
A client credential record is at most 4 KiB. A source row contains:
`source_id` (random UUID), immutable `profile_id`, immutable normalized explicit
`project_key`, `source_revision`, `state` (`prepared`, `enabled`, `revoked`, `retired`),
`grant_epoch`, protected 256-bit grant key, registration key, hub session ID/incarnation
and timestamps. `source_revision` covers catalog lifecycle/configuration changes, not
ordinary mutable display-name/role changes on the session. The local registry key is
`desktop-shared:<profile_id>:<source_id>`; fresh persisted UUID registration/reincarnation
keys retain the existing hub replay contract. Only one non-retired Claude Desktop source
is allowed per profile.
Identifiers and project are not accepted from MCP tool arguments; the hub still derives
authorship and enforces project/topic membership from the registered source session.
The same OS user's other explicitly configured profile has a different source and key.

There is no cwd/project auto-detection in shared mode. Changing its project retires the
old source and creates a new UUID through an operator preview/CAS flow. It never rewrites
old messages, memberships, operation owners or queued payloads. Retired-source history
remains an operator-visible separate identity; it is not exposed to the new project.
The source cannot be renamed into conversation scope: mutable display names/roles do not
change its immutable public `identity_scope`.

### 6.3 Local grant bootstrap and IPC binding

A new, dedicated `ipc.hello` branch uses `client: shared-source` and the next runtime
contract. It cannot enter the existing `shim`, `hook`, management CLI or `vendor: other`
branches. Standard CLI bindings reject shared-source fields; shared bindings reject vendor
conversation, hook, endpoint and wake assertions. A wrapper compiled/configured for shared
mode never examines `_meta` to switch into a CLI root. Each validated connection is pinned
to one source; multiple wrapper processes may share the same source grant.

The native IPC layer first verifies same-principal/private endpoint and the peer's declared
PID against the OS-observed peer PID, and retains exact process-birth evidence. Then a
bounded two-step challenge authenticates possession of the private integration grant:

1. The peer sends only its configured nonsecret `source_id`, profile identity, runtime
   contract and own PID. Unknown, disabled or cross-profile sources fail before admission.
2. The daemon issues a 32-byte random nonce bound to this connection, daemon boot epoch,
   source ID, profile ID, grant epoch and observed peer PID/birth. It expires after 5 seconds;
   at most one challenge exists per connection, within the existing 256-connection bound.
3. The wrapper reads its epoch/key from a verified private credential record outside the
   plugin cache. It returns HMAC-SHA256 over a fixed versioned JSON array containing exactly
   those challenge fields. Verify using constant-time comparison, strict lengths and one-shot
   nonce consumption. The grant key never crosses IPC and is absent from tool schemas,
   arguments, results, logs, public manifests and environment dumps.
4. Immediately before pinning and before every admitted operation, recheck enabled state,
   grant epoch, profile/source revision and live process-birth ownership. Recheck after any
   awaited external/probe result. A stale connection cannot become current merely because
   its HMAC previously verified. An invalid proof closes this connection only.

The exact challenge schema and canonical serialization must be in executable protocol
schemas and PROTOCOL before implementation. Private setup creates a `prepared` catalog row,
atomically publishes the matching private client credential file, then transactionally enables
that exact revision/epoch. A crash between steps remains disabled; a credential file alone
cannot enable a source. A private, revision-bound operator reconciliation can complete an
unchanged prepared setup; normal MCP startup cannot. Revocation fences the database row
first; stale files or paused old processes cannot restore it. Cross-user ACL/peer denial and
cross-profile credentials are tested. Same-account malicious code that can read private files
is outside the existing OS-account boundary; this is not executable attestation or a sandbox
against the account owner. An unbound caller without the grant receives no source authority.

### 6.4 Source lifetime, grants and retained work

Source authority has a durable identity independent of a particular wrapper process, chat,
connection or daemon boot. A peer binding still has its own process-birth/connection/grant
epoch fences. One chat closing cannot retire the source, and closing a wrapper only invalidates
that connection. With no connected wrappers the source is idle, not positively retired.
Daemon restart restores enabled catalog entries and uses the existing hub registration/replay
and reincarnation rules; a lost registration reply cannot create another source. The selected
source remains distinct from every CLI session, including a CLI conversation accessing the
shared extension in parallel with its own per-conversation plugin.

Tracked operation ownership becomes an explicit local discriminated type. Existing CLI
owner facts remain unchanged. Shared owner facts are `(shared-source-v1, profile_id,
source_id)` plus the pinned hub session identity; they exclude transient peer PID, daemon
boot and grant epoch. Every `send`/explicit `ack` still has a fresh operation UUID and its
own atomic observation/outbox admission. A currently authorized connection to the same source
can look up retained common outcomes after wrapper/daemon restart or grant rotation. It
cannot adopt a different source, profile, retired project or CLI owner's observations.
Existing confirmation retention limits and unknown semantics remain; shared history is not
an unbounded archive. No automatic resubmission follows a missing observation.

Revocation is **access revocation, not cancellation of admitted work**. A local preview with
full revision/CAS and request UUID identifies the source and retained queued/in-flight counts,
and warns that previously admitted work may still commit or be replayed with its existing key.
The durable revoke transaction disables new admissions, increments grant epoch and makes all
old connections stale. Already admitted outbox work retains the prior authorization decision,
source identity, payload and replay key and may finish through the normal queue. No queued
row is silently deleted, rebound to a new source or marked undelivered. Disposition remains
an independent exact-row operator action under DESIGN §19; revoke does not invoke it.

Revocation/retirement also persists a replayable `session.gone` transition for the current
hub incarnation; live notifications and direct addressing stop once the hub applies it.
The existing hub preserves topic membership and continues capturing topic deliveries for
gone sessions. Revoked-source backlog may become visible after explicit re-enable; retired
sources can continue accumulating topic deliveries. This contract does not prune history
or automatically unsubscribe them. The transition does not invalidate prior message-send
replay keys or prove an in-flight operation failed.
Explicit re-enable follows the existing persisted reincarnation protocol for the same hub
session ID before new admission, including uncertain-reply reconciliation.
A revoked source is marked revoked locally; no model client may read it or its outcomes.
Operator inspection remains available. Explicit local re-enable of the **same source and
project** rotates the key/epoch and restores access to that source's retained common outcomes;
it does not refresh old connections or resend anything. A retired source cannot be re-enabled
or have its ID reused. Its queued work retains its original identity for normal reconciliation,
while operator access to retained history remains. Source retirement is not revocation of
already admitted hub work. Persist the lifecycle request UUID and complete revision so repeats
are idempotent, conflicts reread rather than overwrite, and interrupted credential publication
fails closed. Do not expose these lifecycle actions as MCP tools.

At the admission/revocation race the daemon transaction is the linearization point: a request
committed to outbox before revoke is admitted; one checked after revoke is rejected before
admission. Recheck any asynchronous preparation before that transaction. A late response may
record the already admitted operation's result but cannot authorize a new request. A response
lost at the boundary remains unknown, not permission to retry.

### 6.5 Common state and delivery semantics

Name, role, status line, topics, inbox, board access and receipts belong to the one source.
A body served to chat A or an explicit ack from B advances that shared source's read state;
it does not prove all chats or a human read it. Header-listing and receipts follow the existing
specified method semantics. Direct messages target the shared handle, never a specific chat.
Concurrent board writes retain CAS, and operation UUID collisions remain rejected rather than
interpreted as permission to resend. Shared mode has `capability: none`, `wake: off`; model
status updates cannot enable hooks or native wake. Reads and sends occur only through explicit
tool calls. No shared-source SessionStart/SessionEnd hook or idle turn is installed.

## 7. Provisioning, activation and recovery

Vendor packages contain the pinned Node runtime, native addon, JS payload, notices and
manifested hashes. Prefer fully bundled platform-specific artifacts; an explicitly
supported lightweight wrapper may fetch only a release-pinned verified artifact. Neither
hook execution nor ordinary reconnection downloads or compiles dependencies. Claude
Desktop uses a qualified binary MCPB wrapper; OpenAI uses its supported local plugin/MCP
installation route. Host trust and enterprise policy remain user-controlled.

Reuse content-addressed runtime directories. Add a private `selected-runtime` record with
full revision/CAS and an activation journal identifying source/target digests, compatibility
contracts, state schema and phase. These files are separate from message contents. Stage
and verify under a bounded provisioning lease; concurrent identical candidates converge.
Never modify an existing immutable payload. Signature/package-origin checks establish
distribution trust; hashes only establish integrity against the trusted manifest.
Verification requires the reviewed Kommutator publisher identity or an explicitly pinned
release-manifest trust root. A valid signature from an unrelated publisher is rejected.
Trust-root rotation requires a separate reviewed migration, not a permissive retry.

First setup may select its verified initial runtime while no prior profile state exists.
For an existing installation, installing/updating a wrapper stages a candidate only.
It may connect to a compatible selected daemon, or show that activation is required.
The management action names the exact candidate and affected profile; it is human/local
operator-controlled, not available as an agent peer request. An older wrapper never
changes the selection or downgrades the database to suit itself.

```mermaid
stateDiagram-v2
  [*] --> Staged: Verify immutable candidate
  Staged --> Prepared: Explicit activation and compatibility checks
  Prepared --> Quiescing: Durable journal and coordinated shutdown
  Quiescing --> Selected: Positive old-owner exit and selection CAS
  Selected --> Starting: Release activation gate, start target
  Starting --> Verified: Target backup and migration, coordinator verification
  Prepared --> Blocked: Unsafe or incompatible
  Quiescing --> Blocked: Uncertain exit
  Selected --> Blocked: Startup or migration failure
  Starting --> Blocked: Backup, migration or readiness failure
  Blocked --> Prepared: Explicit evidence-based reconciliation
```

Use a separate activation lease for selection/journal mutation and a lifetime lease for
the daemon. Lock order is activation before lifetime acquisition; a running daemon never
requests activation while holding lifetime ownership. Launchers read the activation journal
under the activation lease, release it, then spawn; the child reacquires the gate, validates
the same selected digest/revision, takes lifetime ownership and binds before opening state.
An updater holds activation while quiescing the old daemon; the daemon's shutdown path
does not need activation. After verified exit, publish target selection plus `starting`,
release the gate, and spawn. The updater never opens the database for an offline backup:
a legacy launcher ignores the activation lease and could otherwise open the same state.
Three entry modes are explicit:
- First setup is a short-lived local coordinator: under activation ownership it atomically
  publishes the initial selected digest and a fresh `starting` journal epoch with
  `source: absent`, after verifying no prior state database exists. The target owns both
  fences before initializing a new database; no source backup is possible or required.
  The coordinator verifies and publishes `verified` as below. Unexpected existing state
  blocks this mode; it must never be treated as an empty first install.
- Ordinary lazy restart from an already `verified` selection validates the exact selected
  runtime and expected current schema under both fences. It needs no new coordinator,
  backup or migration. Any schema mismatch blocks and requires explicit activation.
- An upgrade or incomplete `starting` epoch follows the coordinated activation path
  below; it cannot masquerade as ordinary lazy restart. A crashed coordinator is reconciled
  explicitly using the retained epoch and evidence, never an automatic new attempt.

The target accepts only the journal's exact digest/revision, acquires lifetime ownership
and the exclusive configured endpoint, then releases activation ownership. Only then may
the target inspect the source database using a raw non-migrating read-only SQLite
connection, make and check `VACUUM INTO` backup, and then migrate through a dedicated
activation path. Do not instantiate the existing Registry/store constructors before
the backup check: they can migrate during construction. Validate the source schema,
backup schema and `quick_check` before any migration. First setup uses only the explicitly
absent-source branch above.
It retains lifetime ownership and the endpoint continuously through backup, migration,
normal operation and final database close. This guarantees cooperative exclusion only
after legacy producers and in-flight contenders have been positively quiesced as in §8.
If an unexpected legacy listener is observed, block before state access and reconcile the
actual owner. Do not claim endpoint ownership prevents a paused legacy unlink or that a
new lease prevents an old-schema restart after a pre-migration target crash.

During `starting`, serve diagnostics only: no session admission, mutation RPC, hub flush
or delivery side effect is allowed. The target reports exact runtime/birth, selection
revision, checked backup and local migration/readiness evidence to the external activation
coordinator. The coordinator independently verifies these facts and acquires activation
ownership to CAS the journal to `verified`; it does not acquire the lifetime lease or
open the database. The target never reacquires activation while holding lifetime ownership.
It rereads the atomically published verified journal for its exact revision/epoch before
opening admission. An absent or crashed coordinator leaves diagnostic-only startup blocked
for explicit reconciliation, never normal operation or rollback. Hub connectivity is a
separate post-activation observation, not proof of local state safety.

Before selection, an existing owner must stop positively; no forced PID kill based on
timeout. A checked backup precedes migration, and pending/blocked work is retained.
Crash reconciliation reads phase, selection revision, ownership and actual running version.
An interrupted or ambiguous activation is blocked, not automatically rolled back or
retried. A matching already-running target can be reconciled only after independent checks.
Do not restore a pre-activation database after new admission. Fix forward or use an
explicitly proven schema-compatible recovery; old runtime availability is not proof.

Ordinary wrapper uninstall removes its integration only. Shared runtime/state and another
wrapper's daemon remain. Automatic runtime garbage collection is deferred; retain payloads
referenced by current/previous activation, live processes or unresolved recovery evidence.

## 8. Compatibility and contract migration

The new platform/profile/birth/activation contracts require a versioned local runtime
contract and, where persisted records change, a daemon schema migration. Allocate numeric
versions against the then-current baseline during implementation; do not promise current
contract 4/schema 6 remain sufficient. Reserve runtime contract 5 and daemon schema 7
against the current contract4/schema6 baseline, and recheck numeric allocations immediately
before implementation. Existing CLI row meanings and observation-owner facts are preserved.
Shared-source catalog/grant/lifecycle and operation-owner records require the new daemon schema.

The shared mode also reserves hub schema 9 against current schema 8, adding immutable
`identity_scope: session | shared-source` and `source_kind: claude-desktop` for shared rows.
Keep the existing public vendor enum: this source serializes as `vendor: other`, but only
from the dedicated authenticated shared admission branch. It cannot register through the
existing generic `other`/shim/CLI path. This explicit wire representation is not a fallback
for failed CLI identity. Existing rows migrate to `identity_scope: session` with no source
kind; the label does not invent stronger conversation evidence for historical generic rows.
The hub validates the scope/kind/vendor combination and refuses scope or kind changes through
update or reincarnation. A generic registration cannot claim shared scope, and an existing
shared row cannot be adopted by generic registration even with its ID/incarnation.

Both sides of `hello` negotiate `shared-desktop-source-v1`; a new daemon must observe hub
support before registering or sending shared work. Missing support leaves only that source
pending with a fixed compatibility error. Never omit scope/kind to make old hubs accept it.
Shared admission and every source-owner result require the negotiated typed contract.

This avoids a new vendor enum breaking existing session-list parsers. Legacy peers may
continue ordinary session traffic and listing; do not hide shared rows or replace the result
with a fleet-wide upgrade error. Current legacy object parsers can discard unknown fields,
so the hub also requires an immutable `shared-` prefix in shared source names/handles, even
when renamed. The rest of the name is editable within existing identifier limits. The
server rejects removal of the prefix and resolves collisions under normal name allocation;
it does not change an established handle while serializing it. Legacy users see, for example,
`shared-claude-desktop@workstation` with vendor `other`. Qualified clients additionally render
“Shared Claude Desktop source — all chats” from immutable scope/kind, independent of editable
role/status. Legacy clients are not advertised as understanding shared semantics, but can
address the explicitly shared handle. Test old-version Session/list parsing against actual
new hub results before claiming this interoperability. Old local wrappers cannot bind to
the new runtime contract; their profile migration still coordinates wrapper upgrades.

Session serialization, storage, hub results, listings, dashboard and CLI/MCP whoami/status
preserve scope/kind for qualified clients. No model argument selects authority. Scope/kind
travel only from daemon-owned registration; a display name alone never grants shared access.
Allocate feature/schema checks in executable schemas, PROTOCOL and DESIGN §19 together.
Upgrade and verify the existing hub before enabling shared clients; this is an announced
coordinated release, not an extra hub deployment or broader network exposure.

Document the recovery amendment in DESIGN §19 before implementation; synchronize PROTOCOL
and executable schemas for any local hello/capability changes. Pure management diagnostics
must remain usable without guessing a chat, exposing secrets or starting another daemon.

| Old/new combination | Required behavior |
| --- | --- |
| Compatible new wrapper and selected daemon | Connect; never replace merely because package versions differ |
| New wrapper and incompatible selected daemon | Diagnostic and explicit coordinated activation |
| Old wrapper and newer daemon | Reject incompatible binding; never downgrade selection/state |
| Legacy POSIX daemon without lifetime lease | Persistent producer quiescence and verified contender exit before migration |
| Legacy whole-second macOS owner vs new exact birth | Incomparable; retain rows and require qualified new-owner recovery |
| Windows client and WSL daemon | Never discover or connect through local fallback |

Legacy migration has an explicit precondition, not an inferred lease guarantee. Inventory
and persistently disable every legacy launch producer for the profile: application MCP
entries, hooks, background clients, logon/autostart jobs, service restart policies and
release updaters. Positively verify exit of all old lifecycle writers, daemons and already
spawned contenders, including a contender paused inside stale-path cleanup. Unknown
process evidence or a producer outside operator control blocks supported migration.

These producers must remain disabled across coordinator/target crashes and reboot until
the new contract is verified; disablement only in a running process is insufficient. Keep
a private migration checklist and the previous configuration for explicit recovery. After
verification, restore only producers pointing to qualified new-contract launchers/hooks.
Do not re-enable old entries, even when their plugin cache is still present. If this
quiescence cannot be established and maintained, report legacy migration unsupported and
leave the profile blocked; do not proceed with a best-effort takeover. Deliberately running
an old binary outside these controls is outside the supported migration procedure.

In particular, a target crash before schema migration leaves a database the legacy daemon
may still read; the blocked journal alone cannot stop it. After migration, old readers
must refuse the new schema before new work is admitted, but this does not replace producer
quiescence. Do not hot-adopt a live PID with a differently formatted birth. Preserve legacy
sessions, outbox, generation tombstones and observations; no same-name/cwd alias migration.

## 9. Bounds, diagnostics and failure handling

Preserve the 1 MiB frame limit, 128-root MCP pool limit, 16 pending operation lookups and
existing hook 90/140 ms timers with the temporary full-process limit strictly below 300 ms.
Native transport adds explicit 256-connection and 64-pending-native-operation per-process
limits as proposed initial ceilings; qualification must exercise rejection/backpressure.
Do not enqueue unbounded ThreadSafeFunction completions. Cancellation marks the initiating
epoch closed; every late completion rechecks its owner/epoch before publishing a result.
It does not undo an already committed mutation. Native reads/writes pause under
backpressure. Only a positively identified pre-dispatch rejection establishes non-admission.
After dispatch, a lost result, cancellation or overflow leaves the outcome uncertain;
retain operation UUID/replay evidence and never infer permission to resend from its absence.
Ceilings are resource safeguards, not throughput or latency service promises.

| Failure | Response / retained evidence |
| --- | --- |
| Lock busy or peer probe unavailable | Bounded unavailable; no lock removal or second state writer |
| Process access denied / incomparable birth | Unverified owner; no guessed retirement or message delivery |
| Pipe/socket peer or profile mismatch | Close connection, fixed diagnostic, no identity binding |
| Missing CLI conversation/project evidence | Unsupported CLI cell; no shared fallback |
| Shared source disabled, revoked, wrong grant or wrong profile | Deny admission; preserve previously admitted work and fixed diagnostic |
| Hub lacks shared-source feature | Shared source pending; do not omit scope/kind or bypass dedicated admission |
| Hub unavailable during first registration | Explicit prerequisite failure; no borrowed session |
| Hub fails after tracked admission | Preserve operation/outbox and unknown result; lookup, no blind resend |
| Candidate corrupt, wrong architecture or blocked signing | Leave selected runtime unchanged; actionable setup state |
| Host job/process cleanup prevents independent daemon lifetime | Unsupported launch cell; no policy bypass or silent attached daemon |
| Interrupted activation or filesystem replacement | Retain journal/candidate/work; reconcile, no blind rollback |
| Plugin cache removed | Existing immutable runtime and other clients remain operational |
| Duplicate hub host ID / current-generation replacement | Suspend reconnect, report identity conflict; no automatic rename/replay |
| Oversized/malformed IPC or exhausted queue | Contain the connection/request; preserve other clients |

Diagnostics report fixed phase/reason codes, actual wrapper/runtime/daemon versions,
compatibility, native environment, local readiness, hub state and caller state separately.
Do not expose keys, raw paths, arbitrary remote text, chat bodies or process command lines.
Windows/WSL labels help users select the correct environment without merging identities.

## 10. Verification, traceability and delivery

| PRD requirement | Components/decision | Required evidence |
| --- | --- | --- |
| R1 | Conversation/shared adapters, existing daemon/hub, D3/D6 | Real native direct/topic exchange and board CAS in each selected cell |
| R2–R3 | Pinned clients, process evidence, source catalog, D2/D3/D6 | CLI same-cwd separation/resume; explicit immutable shared project and safe replacement |
| R4–R5 | Provisioner/private setup, D4/D6 | Clean vendor CLI/GUI onboarding, explicit shared opt-in, trust/policy denial and no developer tools |
| R6 | Lifecycle/lease/IPC, D1/D2 | Concurrent starts, exact one writer, wrapper exit/uninstall |
| R7 | Profile resolver, D1 | Windows + WSL and two-WSL-distribution independent restart/update |
| R8 | PlatformServices, D2 | Cross-user/remote pipe denial, reparse/link substitution, malformed frames |
| R9 | Activation coordinator, D4 | Interrupted stages, mixed versions, old-client race and retained admitted work |
| R10 | Existing tracked operations plus D3/D4 | Offline established owner, absent registration, lost response and lookup |
| R11 | Qualification manifest and installation docs | Exact app/mode/OS/CPU/MCP/package matrix and limitations |
| R12–R13 | Source catalog, local grants, public scope, D6 | Shared A/B/A identity, unconfigured denial, labels in whoami/status/listings/dashboard |
| R14 | Existing receipts/CAS plus shared operation owner, D6 | Common unread/state, concurrent UUID/CAS cases, no per-chat delivery claim |
| R15 | Source lifecycle CAS/audit and immutable outbox, D6 | Disconnect/restart, revoke/admission race, old-grant rejection, same-source re-enable and retained lookup |
| R16 | Private grant files and native IPC, D2/D6 | Wrong profile/source/key/epoch, cross-user and unbound-peer rejection; CLI cannot downgrade |

Add native CI for platform primitives and package smoke tests, plus actual vendor CLI
acceptance for all four CLI cells and GUI acceptance for the Windows shared Desktop cell
on the intended OS/architecture. Implementation and isolated prototypes are authorized;
missing native evidence blocks support/release claims, not development. Exercise cold-launch races repeatedly, PID reuse, crash
while holding locks, changed ACLs/parent links, locked Windows binaries, shutdown with
pending I/O, and stale/incompatible wrappers. Run sanitizer/native memory checks in CI.
On Windows exercise allowed and denied job breakaway, including kill-on-job-close hosts;
on macOS verify actual GUI descendant cleanup does not terminate another app's shared
daemon. A successful detached spawn alone is not evidence of independent lifetime.
Pause a legacy contender after its stale-path probe and before unlink: migration must
refuse target startup until its exit is positively verified. Crash the target before the
schema bump, then attempt legacy launch through each configured producer and after reboot:
persistent disablement must prevent it, otherwise the migration gate fails. Also inject
coordinator crashes before/after verified-journal CAS and target backup/migration crashes.
Verify no concurrent writer and no admission before the exact verified epoch. Exercise
duplicate host IDs across Windows/WSL and two distributions, including preflight races;
test both observed-reason and reasonless termination against the
[bounded-reconnect matrix](reconnect-contract.md#deterministic-qualification-matrix);
preserve queued identities throughout. A written contract is not a passed execution gate.
Sign/notarize the delivered macOS executable/addon and sign Windows artifacts; test normal
quarantine/policy behavior without bypass instructions. These are release gates, not claims
that signing infrastructure or test machines already exist.

Existing Linux behavior must pass ordered build/typecheck/test and packaging gates.
No prototype closes day-long delivery, subnet deny, unattended hub reboot or native idle
wake acceptance. Publish only passing cells with their version-matched instructions;
retain the one-release-per-day policy. The source catalog, authentication and recovery
contracts above must be copied into DESIGN §19 and reconciled with PROTOCOL/executable
schemas before behavior implementation. No native feature is released merely because these
documents or isolated primitive tests pass. Implementation sequencing in [plan.md](plan.md)
must reference these decisions after review. No platform code or runtime changes are made
by approving this design.
