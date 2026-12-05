# ADR 001: Independent environment ownership and lazy daemon lifecycle

Status: proposed; prior technical review complete. Implementation was authorized on
December 4; native qualification remains pending.

## Context

The user requires native Windows and WSL to operate simultaneously with independent
daemons. Within an environment, Claude and Codex must share one daemon per user/profile.
PID files and a check-then-spawn sequence cannot exclude concurrent starts. Existing
Unix code uses socket ownership; old clients do not understand a new lifetime lease.

## Decision

Scope ownership to environment, OS principal and canonical private profile. Keep existing
POSIX default state; fresh Windows uses private LOCALAPPDATA. Never discover or manage
another environment as fallback. Use lazy activation without a privileged service.
Each profile also requires a distinct stable hub host ID: the existing hub replaces a
connection using the same `Config.host`. Fresh IDs retain a 128-bit random suffix; snapshot
preflight detects known collisions but is not an atomic reservation. Current-generation
replacement with the explicit reason suspends reconnect. Reasonless termination still
uses the proposed [bounded reconnect contract](reconnect-contract.md) and its qualification gate;
this rule does not claim complete collision detection.

The daemon obtains a persistent OS-held lifetime lease and exclusive local endpoint
before opening mutable state. Retain both until shutdown closes the database and IPC.
The lock inode is never deleted for ordinary crash recovery. A busy/unverified owner
means bounded failure, not permission to replace it. This excludes participating new
binaries, not legacy binaries that ignore the lease and may unlink a newer socket after a
paused stale-path probe. Legacy migration requires persistent disablement of all launch
producers and verified exit of all in-flight contenders through crash/reboot, until the
new contract is verified. If that cannot be established, supported migration is blocked.

## Alternatives considered

- **One physical-host daemon across Windows/WSL:** reduces connections but violates the
  user's isolation requirement and adds a cross-environment authorization bridge.
- **One daemon per app:** simplifies app ownership but duplicates queues/configuration
  and fragments cross-vendor operations; rejected for the normal profile.
- **PID-file-only or named-mutex-only ownership:** simpler, but PID reuse and Windows
  predictable-name squatting undermine safe ownership; not enough as sole authority.
- **Always-on launchd/Windows service:** useful for unattended operation, but adds startup
  policy and installation requirements before pull-only use needs them. Deferred.

## Consequences

Closing one app does not terminate another's daemon. Windows and WSL update independently.
Multiple temporary contenders are possible, but only one state writer is permitted.
User-space timeouts do not bound kernel stalls. Native startup/recovery and cross-environment
coexistence require actual OS tests. See [the lifecycle design](tech-design.md#5-startup-singleton-ownership-and-shutdown).
