---
type: tech-design
feature: desktop-platform-clients
status: draft
review_decision: proceed
date: 2026-12-02
decisions:
  - "D1: One lazily started daemon per native environment, user and profile; Windows and WSL remain independent."
  - "D2: A narrow prebuilt Node-API platform layer supplies native ownership, private IPC and filesystem primitives."
  - "D3: Desktop session admission requires qualified per-call conversation and project authority; unsupported cells fail closed."
  - "D4: Immutable bundled runtimes are staged separately from explicit, journaled shared-runtime activation."
  - "D5: Persist bounded fast retries and slow automatic half-open recovery; only reported replacement requires local recovery."
components:
  - PlatformServices
  - ProfileResolver
  - RuntimeProvisioner and ActivationCoordinator
  - DaemonLifecycle and local IPC transport
  - DesktopAuthorityAdapter and pinned client pool
  - PrivateSetup and diagnostic projection
risks:
  - "An app may expose MCP without usable chat authority; keep its cell unsupported rather than share a mailbox."
  - "Native code expands the trusted surface; keep OS primitives narrow, unprivileged, bounded and independently reviewed."
  - "Old clients ignore new lifecycle leases; require exclusive endpoint ownership, schema fencing and coordinated migration."
  - "Disk stalls can exceed user-space deadlines; preserve uncertainty and do not force a second writer."
  - "Actual OS signing, GUI launch and privacy behavior remain unqualified until native acceptance."
  - "Reasonless duplicate-host closure requires a reviewed bounded-reconnect policy before concurrent native qualification."
---

# Native desktop client architecture

## 1. Scope, evidence and decisions

This design consumes the reviewed [PRD](prd.md) and [research](research-brief.md).
The user authorized detailed design, including simultaneous independent Windows and WSL
daemons. This document proposes implementation contracts; it neither executes native
probes nor certifies any desktop application/build. Existing hub deployment, port 8787,
shared-key authentication and single-subnet exposure remain unchanged.

The implementation baseline is the current TypeScript daemon/MCP architecture. In
particular, [bootstrap.mjs](../../../plugins/runtime/bootstrap.mjs) already verifies and
copies immutable runtime payloads outside vendor caches. Extend that mechanism, not a
second competing installer. Native Windows ownership and secure IPC are not implemented
by the existing named-pipe placeholder in [paths.ts](../../../packages/agentd/src/paths.ts).

The decisions and genuine alternatives are recorded in
[D1](adr-001-environment-and-lifecycle.md), [D2](adr-002-native-platform-services.md),
[D3](adr-003-desktop-authority.md), [D4](adr-004-runtime-provisioning.md) and
[D5](adr-005-bounded-reconnect.md). The next-stage [feasibility record](native-feasibility.md)
separates actual native inventory/installer preparation from unexecuted application probes.
First engineering cells are macOS ARM64 and Windows x64; minimum OS/app versions remain
qualification outputs. Intel Mac and Windows ARM64 are not included by implication.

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
| CLI desktop authority module | Exact app-mode evidence into an identity-pinned client | Accept model-supplied identity or guess by cwd |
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

## 6. Desktop authority and project bootstrap

`DesktopAuthorityAdapter` is selected by the installed integration profile and an exact
qualified application/mode range, not a loose client-name regex alone. Its output contains
validated conversation/root evidence, lifecycle epoch, process evidence and project context.
These are local typed facts; the model cannot supply or override them through tool arguments.
Each admitted chat owns a separate pinned IPC connection, including chats sharing one MCP.

| Integration | Authority path | Current release disposition |
| --- | --- | --- |
| Existing Claude Code | Current owner-scoped hook generation and process-birth contract | Preserve; qualify the native package separately |
| Existing Codex/local OpenAI root contract | Matching per-call root metadata plus trusted context bootstrap and shim ownership | Reuse only for exact verified desktop modes |
| Claude Desktop chat | A supported host-supplied per-call conversation and project authority path must be demonstrated | Unsupported until demonstrated; no invented chat-ID API |
| Hosted/cloud or unidentified mode | No local authority contract established | Unsupported in this milestone |

MCP `clientInfo`, connection IDs, protocol-session IDs, cwd and parent PID do not establish
a conversation. MCP notifications do not authorize an idle model turn. Protocol revision
negotiation is separate from conversation identity; implement only tested revisions.
Missing or conflicting authority returns a fixed unsupported/unbound diagnostic before
any session admission. Never fall back to `vendor: other` to bypass identity checks.

Project bootstrap is equally mandatory. Existing hook-produced root context remains
authoritative where qualified. A desktop mode without it needs a supported host event or
per-call context path recorded in its adapter contract. Workspace-less mode is excluded
until a separate trusted project choice is specified; neither extension-cache cwd nor a
model argument chooses project membership. No automatic shared global mailbox is created.

The local adapter label need not become a new hub Vendor enum. Map only qualified cells
to an already-supported public vendor value while enforcing the full local adapter
contract; if the required public semantics cannot be represented, that cell is blocked
for a separately reviewed hub-compatible change. The first milestone must not require
an unannounced hub upgrade.

Conversation switching retires/fences the old binding only using positive qualified
lifecycle evidence. A closed MCP transport does not prove the desktop conversation ended.
Process replacement and resume use the existing predecessor eligibility rules only where
their evidence holds. Otherwise preserve retained work and report unavailable authority;
do not adopt another chat's observations. A new chat/owner cannot query old outcomes by
guessing operation UUIDs. App-specific continuity is a native acceptance gate, not a claim
that process birth alone solves desktop resume.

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
contract 4/schema 6 remain sufficient. Keep the hub protocol and hub schema unchanged.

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
| Missing app conversation/project evidence | Unsupported cell; setup diagnostics only |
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
| R1 | Authority adapter, existing daemon/hub, D3 | Real native direct/topic exchange and board CAS |
| R2–R3 | Pinned clients, process evidence, D2/D3 | Same-cwd multi-chat, switching/resume, unsupported-context rejection |
| R4–R5 | Provisioner/private setup, D4 | Clean GUI onboarding, trust/policy denial and no developer tools |
| R6 | Lifecycle/lease/IPC, D1/D2 | Concurrent starts, exact one writer, wrapper exit/uninstall |
| R7 | Profile resolver, D1 | Windows + WSL and two-WSL-distribution independent restart/update |
| R8 | PlatformServices, D2 | Cross-user/remote pipe denial, reparse/link substitution, malformed frames |
| R9 | Activation coordinator, D4 | Interrupted stages, mixed versions, old-client race and retained admitted work |
| R10 | Existing tracked operations plus D3/D4 | Offline established owner, absent registration, lost response and lookup |
| R11 | Qualification manifest and installation docs | Exact app/mode/OS/CPU/MCP/package matrix and limitations |

Add native CI for platform primitives and package smoke tests, plus actual GUI acceptance
on the intended OS/architecture. Exercise cold-launch races repeatedly, PID reuse, crash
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
retain the one-release-per-day policy. Implementation sequencing in [plan.md](plan.md)
must reference these decisions after review. No platform code or runtime changes are made
by approving this design.
