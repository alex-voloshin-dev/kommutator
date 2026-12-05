---
type: tech-design
feature: native-private-profiles
status: draft
review_decision: proceed
date: 2026-12-04
decisions:
  - "P1: Native held directories and closed record names delimit filesystem authority."
  - "P2: Random revision envelopes and one writer lease provide cooperating-writer CAS."
  - "P3: Publication uncertainty is retained and never automatically retried."
  - "P4: Profile initialization is explicit and never infers migration from absence."
components:
  - Native verified directory and private record primitives
  - Typed dormant PlatformServices facade
  - Native target fixtures and Linux control fixtures
risks:
  - "Unqualified target semantics require native execution before support claims."
  - "Filesystem restrictions deliberately exclude unverified local storage."
  - "Random revisions provide probabilistic uniqueness, not rollback protection."
  - "Publication uncertainty requires higher-layer reconciliation."
---

# N03 private profile and file contract amendment

This document fills the API and persistence details of approved parent task N03. The
[parent PRD](../desktop-platform-clients/prd.md) and [plan](../desktop-platform-clients/plan.md)
both passed `handoff-load` with `ready: true` on 2026-12-04. No child PRD is introduced.
Parent G4–G6 and R6–R8 are implemented by verified profile scope, cooperating-writer
exclusion and private CAS records. G1–G3 and G7 continue through the parent's remaining
tasks; this foundation provides no network registration, vendor identity, installer or
source admission. No parent requirement is declared qualified by this amendment.

Prior decisions consulted: [protocol authority](../../knowledge/protocol-and-boundaries.md)
keeps file identity separate from session authority; [vendor evidence](../../knowledge/vendor-evidence-gates.md)
forbids native support claims from synthetic tests. The existing N02 `openProcess` and
`acquireLease` remain unchanged and dormant. Production packages must not import N03.

The software-engineer found these details unspecified and switched to the architect role
before source changes. [Round 1](review-design-1.md) found changes;
[round 2](review-design-2.md) independently approved the revision, with two external minor
clarifications incorporated before handoff. This is a design approval, not implementation
or platform qualification.

## 1. Security and supported storage

The boundary is another unprivileged OS principal. A hostile administrator, malicious
same-account process, rollback of the entire profile or arbitrary same-account mounts is
outside the guarantee. Nevertheless malformed files, permissive ACLs, path changes and
noncooperating file writes cause bounded refusal wherever detected. No chmod/ACL repair,
link following, fallback transport or automatic relocation occurs.

The native directory object retains all verified ancestor handles, component names and
identities. Every read, lease acquisition and publication reopens the chain from the native
root with no-follow semantics, compares identities and repeats permission/filesystem checks.
The original handle anchors relative operations. A rename/replacement invalidates the
object; it never silently rebinds. Post-publication revalidation also runs before success.
Closed or foreign objects are rejected by native type tags; raw descriptors/HANDLEs are not
returned. Bound live objects to 64 profiles and 64 leases per addon image; limit chains to
256 components and 16,384 UTF-8 bytes. Finalization is backup; explicit close is required.

### POSIX

Walk from `/` using `openat(O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC)` and verify every component,
including root. Ancestors are owned by root or effective UID and not group/other writable;
root-owned sticky temporary directories are allowed. Final directory is UID-owned with no
group/other access. The approved [ancestor ACL amendment](../native-safe-acl/tech-design.md)
and DESIGN §19 permit only its bounded Linux default template or exact Darwin single
everyone deny-delete entry on ancestors. Linux extended access ACLs remain refused;
private directories/files reject extended/default ACLs and Darwin nonempty ACLs. Regular files are current-UID-owned, single-link, with no
group/other permission and no extended ACL. Open with no-follow/nonblocking flags before
testing regular-file type, avoiding FIFO/device hangs. ACL query failure is refusal.

Linux allows ext4 and XFS only for durable profile storage in the initial implementation;
macOS allows local APFS only. Verify filesystem type/locality by held handle at the final
directory and every file. Ancestors may cross local mount boundaries, but network/shared
filesystems anywhere in the chain are rejected. Linux proc/sysfs is permitted only for the
separate OS environment probe, never a profile component. Unknown filesystem types fail
closed. This excludes NFS, SMB, FUSE, overlay, tmpfs, 9p and DrvFs profiles. Qualification can
add filesystem types through explicit reviewed changes; there is no override flag.

Linux derives `wsl` from kernel release/version evidence, not `WSL_DISTRO_NAME`; otherwise
it reports `linux`. Environment probe failure refuses opening. WSL distributions do not
discover Windows or another distro. Restricting storage cannot defend deliberately mounted
same-account external disk aliases; that remains outside the threat model.

### Windows

Accept canonical absolute local drive paths only; reject UNC, device paths, drive-relative
paths, alternate streams, reserved DOS components, trailing dots/spaces and reparse points
at every component. Native canonical volume/file identity, not case-sensitive path spelling,
defines equality. Open every ancestor without delete sharing and revalidate its identity.
The final volume must be fixed local NTFS, with remote protocol information absent;
unsupported filesystems and indeterminate locality are refusal. This excludes WSL UNC and
network/shared locations; do not invoke `wsl.exe`.

For the final directory and every file require current-user SID owner and protected DACL
with effective allow ACEs only for that SID and SYSTEM. Reject null DACL, unknown/object/
callback ACE forms and unexpected trustees. For ancestor directories allow trusted owner
SIDs current user, SYSTEM, Administrators and TrustedInstaller. For every selected component,
reject effective grants to other trustees of `DELETE`, `WRITE_DAC` or `WRITE_OWNER`; for
each parent also reject `FILE_DELETE_CHILD`, which can remove the selected next component.
`FILE_ADD_FILE` and `FILE_ADD_SUBDIRECTORY` on ancestors only create siblings and are allowed;
they cannot authorize replacing an existing held selected component. Read/traverse rights
are also allowed. Expand generic masks before checking; reject unrecognized effective
rights rather than equating every directory write bit with substitution. Audit inherited and
inherit-only flags explicitly: evaluate applicable inherited rights on each selected child,
not just parent ACE inheritance templates. New files receive the strict protected private
DACL at creation. No world-writable ancestor is accepted merely because its current handle
cannot be deleted. Cross-user denial fixtures must verify both read and substitution denial.

## 2. Exact dormant facade and native API

`PlatformServices` is a typed internal facade in the standalone native package, exported
through a separate `./profiles` entrypoint. It does not appear in MCP or active agentd.
Synchronous native calls are bounded by size/count but filesystem calls can block in the OS;
no hard latency guarantee or hook-path use is implied.

```ts
type RecordKey = Readonly<{ namespace: string; key: string }>;
type Revision = string; // exactly 32 lowercase hexadecimal digits, opaque
type ReadResult = { kind: 'missing' } | { kind: 'busy' } |
  { kind: 'present'; revision: Revision; bytes: Uint8Array };
type WriteResult = { kind: 'published'; revision: Revision } |
  { kind: 'conflict' } | { kind: 'busy' } |
  { kind: 'uncertain'; attemptedRevision: Revision };
type LeasePurpose = 'bootstrap' | 'writer' | 'daemon';
type LeaseResult = { kind: 'held'; lease: OpaqueLease } |
  { kind: 'busy' } | { kind: 'unsafe' };
type OpenProfileOptions =
  | { directory: string; mode: 'existing' }
  | { directory: string; mode: 'fresh'; hostPrefix?: string };
type OpenProfileResult =
  | { kind: 'opened'; profile: VerifiedProfile; descriptorRevision: Revision }
  | { kind: 'initialized'; profile: VerifiedProfile; descriptorRevision: Revision }
  | { kind: 'busy' } | { kind: 'conflict' }
  | { kind: 'uncertain'; attemptedRevision: Revision };
type InitializationObservation =
  | { kind: 'observed-same'; descriptor: NativeProfileDescriptor;
      revision: Revision; durability: 'unknown' }
  | { kind: 'observed-other'; descriptor: NativeProfileDescriptor;
      revision: Revision; durability: 'unknown' }
  | { kind: 'missing'; durability: 'unknown' } | { kind: 'busy' };

interface PlatformServices {
  profile: {
    openVerified(options: OpenProfileOptions): OpenProfileResult;
    inspectInitialization(directory: string, attemptedRevision: Revision): InitializationObservation;
  };
  lease: { tryAcquire(profile: VerifiedProfile, purpose: LeasePurpose): LeaseResult };
  files: {
    readPrivate(profile: VerifiedProfile, record: RecordKey): ReadResult;
    replaceCAS(profile: VerifiedProfile, record: RecordKey,
      expected: Revision | null, bytes: Uint8Array): WriteResult;
  };
}
```

All returned handles are opaque and explicitly closable. VerifiedProfile exposes a frozen
validated N01 descriptor and canonical scope diagnostics only; possession of copied fields
never recreates a valid handle. Public objects never accept or expose arbitrary native file
handles. `close()` is idempotent; outstanding leases retain their own directory references
and remain held until closed, even when the profile closes. Closing a profile rejects new
operations. Leases cannot be transferred to another profile or another addon image.

Native names are `profiles.openDirectory(path)` returning a tagged object with
`inspect()`, `readRecord(namespace,key)`, `replaceRecord(namespace,key,expected,bytes)`,
`tryAcquire(purpose)`, `readDescriptor()`, `initializeDescriptor(bytes)` and `close()`.
Descriptor methods use a reserved fixed leaf, unavailable through generic RecordKey.
The facade retains these objects privately. Native entrypoints independently validate all
arguments; JS checks do not replace native trust-boundary checks. Native CSPRNG generates
revision bytes; the facade uses Node crypto for descriptor UUID/host entropy.

`readDescriptor` returns ReadResult. `initializeDescriptor` returns WriteResult and never
overwrites an existing descriptor. It acquires bootstrap then writer internally, checks
descriptor absence and fresh-directory emptiness under that same writer ownership, and
publishes there. It releases both leases in reverse order on every result or exception;
no lease survives a returned uncertainty. A bootstrap or writer contender returns busy.
`openDirectory` alone permits inspection and descriptor initialization but does not enable
generic records: each generic operation validates a bound descriptor inside the writer
section before opening its leaf. A raw directory object cannot create descriptorless state.
Internal already-locked helpers perform checks without recursively acquiring writer.

Namespaces match `[a-z][a-z0-9-]{0,31}` and keys match `[a-z0-9][a-z0-9-]{0,63}`.
Namespaces `profile`, `system` and `lease` are reserved. Generic records are flat files named
`record-<namespace-length>-<namespace>-<key>.bin`; the length prefix makes the mapping
injective. No slash, dot, colon, Unicode or caller-supplied filename is accepted. This
supports later per-source grant and per-operation recovery records without defining their
authorization or payload schemas. There is no delete or enumerate API. Payloads are at most
1,048,576 bytes; empty payloads are allowed. Do not interpret runtime/grant/recovery payloads
here. Applications separately validate their own exact schemas.

Errors carry a fixed code only: invalid-argument, profile-closed, invalid-receiver,
unsafe-profile, unsupported-filesystem, environment-unavailable, unsafe-record,
invalid-record, record-too-large, resource-limit or io-unavailable. They contain no path,
file contents, SID or remote text. Missing is returned only for a verified absent leaf;
permission denied and malformed records are never missing. A publication-related error
after the namespace operation begins is `uncertain`, never an ordinary precommit error.

## 3. Record format, exclusion and publication

Storage uses a binary envelope: eight ASCII bytes `KOMREC01`, 16 cryptographically random
revision bytes, four-byte unsigned big-endian payload length, then exactly that many payload
bytes. Short/overlong/trailing data or length greater than the cap is invalid. Revision is
returned as 32 lowercase hex characters. Every successful replacement uses fresh random
bytes, including when the payload is unchanged. Reusing the immediately previous revision
is rejected/regenerated; CSPRNG failure is an error. Random revision collision is negligible,
not an absolute monotonicity guarantee. Full-profile backup rollback is outside this CAS
contract. The payload of the descriptor record is exactly the N01 `native-profile-v1` JSON
object; the envelope does not add fields to that protocol schema.

There are fixed persistent `bootstrap.lock`, `writer.lock` and `daemon.lock` leaves.
`daemon.lock` is shared with N02, preserving that primitive's signature. All lock leaves
have the same private-file checks. POSIX uses independent open-file descriptions and
nonblocking `flock`; Windows uses `LockFileEx` with `LOCKFILE_EXCLUSIVE_LOCK |
LOCKFILE_FAIL_IMMEDIATELY`, offset 0 and length 1 byte, exactly matching N02 for daemon
ownership. All three purposes use that range on their distinct leaves. Same-process contention must
be excluded and tested; process-scoped advisory locks are not an acceptable substitute.
No lock inode is ever unlinked, renamed or repaired. Lease purpose is an enum, never a path.

`readPrivate`, `readDescriptor` and `replaceCAS` acquire and release the writer lease
internally. Holding that lease externally then calling them returns busy, not reentrant
success. This deliberately serializes bounded readers with writers; no reader retains a
file handle after releasing writer ownership. Bootstrap initialization holds
bootstrap then takes writer; no path acquires them in reverse. Daemon lifetime ownership
does not conflict with writer/bootstrap ownership. Higher-level multi-record transactions
are not provided by this layer.

Under writer ownership, revalidate the profile, open and validate the target, compare its
revision (`null` requires absence), and refuse malformed or insecure existing files without
replacement. Create an unpredictable exclusive private temp leaf in the same directory;
write all bytes with short-write/EINTR handling, flush, close, reopen and validate. Recheck
the expected target revision/absence and full parent chain immediately before publication.
The competing writer cannot advance between these checks while obeying writer ownership.

POSIX absent publication uses same-directory exclusive rename: Linux `renameat2` with
`RENAME_NOREPLACE`, macOS `renameatx_np` with `RENAME_EXCL`. Existing targets cannot be
overwritten; there is no `linkat` fallback or temporary two-link target. An unsupported
primitive is refusal, never overwrite-through-rename fallback. Existing replacement uses
same-directory `renameat`. Flush the directory after publication;
macOS additionally requires successful `F_FULLFSYNC` of the temp before
publication. Windows absent publication uses nonreplacing same-volume move semantics;
existing replacement uses `ReplaceFileW` with strict sharing and ACL verification. Flush
the temp before publication and reopen/flush the resulting file afterward; do not promise
POSIX directory-fsync guarantees on NTFS. Native NTFS crash behavior remains a target gate.

Readers acquire writer ownership before opening, read a bounded exact envelope and close
the handle before releasing ownership. Validate single-link metadata/identity before and
after read and revalidate the parent chain. Cooperative replacement cannot unlink the open
generation during this section. Busy readers return busy, not unsafe-record or missing.
A noncooperating unlink/change can still produce zero links; refuse it without relaxing
the single-link rule. There is no reader snapshot API that outlives the writer section.

`published` means the required platform publication, flush and revalidation operations all
succeeded; it does not prove hardware survival. `conflict` means expected revision/absence
did not match before any target publication; `busy` means writer ownership was unavailable.
Prepublication failure leaves the old target unchanged and raises the fixed error. Once the
publication syscall is invoked, any syscall error, flush error, cleanup error or failed
postcheck returns `uncertain` with attemptedRevision; no blind retry. Successful publication
whose response is lost is also uncertain to the caller. A later successful read can observe
the attempted revision but cannot retrospectively prove crash durability or absence of a
subsequent write. Higher layers must retain their own logical operation identity and decide
reconciliation. The native layer never resubmits, enables a source or replays hub work.

On native exclusive create publication, a known destination-exists result with documented
no-effect semantics is conflict; all other errors after invoking the primitive are uncertain.

Remove only a temp leaf created by this call and still matching its held identity, and only
before publication or after known successful publication. Ambiguous operations retain temp
evidence. Startup never scans/deletes abandoned temp files. A crash may leave harmless
private temp leaves; their retention can cause fresh initialization refusal until a separate
operator recovery design exists. Atomic rename moves the temp name, so a crash after
publication cannot leave a second hardlink to the record. A crash can still lose an unflushed
rename; the next read observes current state only and never proves prior noncommit. If a
target nevertheless has multiple links, refuse it; no automated repair is defined. This
conservative result is preferable to silent reseeding.

## 4. Profile initialization and migration boundary

`OpenProfileOptions` requires an explicit absolute `directory` and mode `'existing'` or
`'fresh'`; only fresh accepts a host prefix. N03 does not create profile directories or
select a default path. The future trusted resolver keeps existing POSIX `~/.kommutator`
and Windows `%LOCALAPPDATA%/Kommutator/default`; caller environment variables are not
profile identity authority. Paths are never accepted from model arguments.

Existing mode requires a valid descriptor, matching native platform/environment/principal/
directory identity. It preserves any valid Ident host, including a migrated host without a
random suffix. Missing or corrupt descriptor never generates a replacement.

Fresh mode first reads the descriptor under writer ownership. If present and valid, return
`opened` with that existing winner, never `initialized`. If missing, prepare a candidate and
call native initializeDescriptor, which takes bootstrap then writer; busy is a bounded
result, not a wait/spin. Under that same writer section, recheck absence and require an empty
directory except verified fixed bootstrap/writer lock leaves before publishing the candidate.
Unexpected legacy config, database, daemon lock, generic record or temp leaf refuses fresh
initialization. Generate UUID and normalize the host prefix in this exact order: lowercase,
replace runs outside `[a-z0-9_-]` with hyphen, strip all leading nonalphanumeric characters,
truncate to 30 characters, and use `kommutator` if empty. Append hyphen plus 128 CSPRNG bits
in lowercase hex, then validate the complete value with N01 `FreshNativeHostId` before
publication. Thus `!Laptop` and `_laptop` both produce prefix `laptop`; punctuation-only
input uses the fallback. Native initializeDescriptor validates absence under writer
ownership and publishes create-if-absent. Native conflict permits one explicit winner read
as part of the fresh-call contract: a validated winner returns `opened`, never initialized;
a busy winner read returns busy and a missing winner returns conflict. This is a bounded
read after proven nonpublication, not a write retry. Descriptor is immutable through N03.

Only a native published result and matching postchecks return `initialized`, meaning this
call completed its required flush protocol. If post-publication facade validation fails,
return uncertain with attemptedRevision rather than throwing an ordinary precommit error.
Any uncertainty returns no profile handle; close that directory and release all locks.
No automatic reread, retry, profile creation or promotion to initialized follows uncertainty.
`opened` means the descriptor was observed valid, not that this call established durability.

The caller can explicitly invoke `inspectInitialization(directory, attemptedRevision)`.
It opens/validates a new directory object, takes writer ownership, reads and validates the
descriptor, compares the observed revision, closes all handles and returns only an
observation. Same/other/missing always has durability unknown; missing is not evidence that
publication never happened. It performs no writes and returns no VerifiedProfile. To use
an observed profile, the trusted caller must separately request existing-mode open, which
is still observation, not retrospective durable initialization. Higher layers decide whether
additional recovery is needed before activation. Invalid/unsafe records remain fixed-code
errors, never missing. Writer-lease acquisition may create its verified persistent lock leaf;
"observation" promises no descriptor/record publication, not a mutation-free filesystem
syscall trace. The amendment introduces no persistent reconciliation journal.

Migration initialization is deliberately not inferred or exposed: existing POSIX adoption
requires a separate reviewed stopped-writer/config-revision contract, because a caller's
`existingHost` string alone cannot prove the configured host or safe migration. The facade
can read a correctly migrated descriptor, and fixtures prove host preservation, but N03
does not mint a descriptor into a legacy directory. This limitation must remain explicit
in the implementation report; it prevents an accidental active-state migration.

The resulting profile is local storage identity, not network setup readiness. N03 performs
no authenticated snapshot preflight and cannot authorize the first WebSocket. Known host
collision/unavailable-hub behavior remains N07/setup work; random suffixes are not host
reservations. No pending work is renamed/rebound and no production config is changed.

## 5. Tests, risks and acceptance

Control fixtures use isolated private directories on a supported local filesystem. Cover
opaque receiver rejection/close/capacity; same-process and child-process lease contention;
bidirectional N02 `acquireLease` versus N03 daemon-lease contention in both one process
and separate processes, proving identical Windows byte range and POSIX lock semantics;
concurrent fresh initialization with explicit busy retry and one winning descriptor/host;
existing migrated host preservation; leading punctuation/underscore and empty host-prefix
normalization validated against FreshNativeHostId; wrong binding; missing/corrupt descriptor refusal;
legacy-directory refusal; traversal/key rejection; empty/max/oversize records; revision
conflict; A→B→A payload with distinct revisions rejecting the first token; unrelated records
unchanged; reader sees only complete generations or busy; crash-released lease and retained
temp; initialized/opened distinction; uncertain initialization releases both leases and
returns no handle; explicit inspection never promotes an observation to durable success.

Target fixtures cover wrong principal, permissive ACL/mode and ancestor ACL mutation,
link/reparse/hardlink substitution, parent rename/replacement, local/nonlocal filesystem
classification, WSL exclusions, locked Windows target and write/flush/publication failures.
Failure injection is compiled only into a separate test addon, not controlled through the
production API or environment. Hooks at prewrite, preflush, prepublish and postpublish force
real cleanup paths; every failure asserts unchanged target or explicit uncertainty.
Deterministic barriers pause a reader after opening the old generation: a contender writer
must return busy; after reader release replacement succeeds. Pause after exclusive rename:
concurrent readers return busy, then observe a complete single-link generation after release;
kill the publisher at that barrier and verify the record has one link and its observation
does not imply durability. No pause-after-linkat test is applicable because no implementation
path may use linkat. A manually planted two-link target is always refused. A fresh initializer
paused before its emptiness check excludes generic mutation; descriptorless mutation is
also refused directly. These tests verify the removed publication windows, not relaxed ACLs.

Linux control success is not Windows/macOS qualification. N17/N18 execute target fixtures
with an actual second account and retained exact runner/compiler/runtime versions; unsupported
fixture environments are reported as open gates, never silently passed. N02W's existing
restricted launcher failure is retained, not repaired by weakening isolation tests.
The narrow ancestor amendment supersedes blanket denial only for its exact recognized forms.
Other macOS nonempty ancestor ACLs remain refused. Native fixtures must exercise the actual default home
and profile chain, not only hand-prepared temporary chains. Usability of the amended policy on such defaults
remains a target gate; no silent ACL relaxation or support claim is permitted.

Known risks and mitigations: restrictive filesystem allowlists may reject usable installations
(actionable unsupported-filesystem refusal, future evidence-based extensions); OS operations
can block (never call from hooks, future bounded async wrapper before runtime adoption);
random revisions do not resist rollback (higher-level replay/backup contracts remain intact);
retained uncertainty/temp evidence can require operator recovery (no automatic deletion or
retry); fresh-only initialization cannot migrate legacy profiles (defer explicit migration);
same-account malicious writes bypass advisory locks (explicit trust boundary and revalidation).

Independent review approved this amendment and its accepted recovery contract is recorded
in DESIGN §19. Before integration, run native build/control fixtures and the repository's
ordered build/typecheck/test gates. No release, install, service restart or native support
claim follows from this work.
