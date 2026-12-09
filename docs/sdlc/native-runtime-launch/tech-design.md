---
type: tech-design
feature: native-runtime-launch
status: draft
review_decision: proceed
date: 2026-12-05
decisions:
  - "D1: A trusted native bootstrap verifies the complete pinned payload before Node or addon load."
  - "D2: Bound private immutable staging and expose selection without activation."
  - "D3: Launch fixed verified children with explicit lifetime and uncertainty semantics."
components:
  - Packaged bootstrap and shared native verifier
  - Private runtime facade and retained image capabilities
  - Immutable staging and N03 selection codec
  - Native child launch and attempt observation
risks:
  - "Initial bootstrap authenticity depends on a qualified distribution route."
  - "Path execution cannot prevent arbitrary same-principal replacement."
  - "Kernel stalls can outlive deadlines and retain resources."
  - "Host jobs can prohibit independent Windows daemon lifetime."
  - "N04 bridge review must precede N05 integration."
---

# N05 — verified runtime provisioning and native child launch

This is the detailed architectural slice of [parent plan N05](../desktop-platform-clients/plan.md#n05--verified-runtime-provisioning-and-native-launch), subordinate to the [parent PRD](../desktop-platform-clients/prd.md), read with handoff `ready: true`, and [parent architecture §7](../desktop-platform-clients/tech-design.md#7-provisioning-activation-and-recovery). No feature PRD is created. Base: `a45d7f48527a2b1e845827d2be088490f979396a`. This is a reviewed design, not implementation or support evidence.

Recall inputs: [current architecture](../../ARCHITECTURE.md), [roadmap](../../ROADMAP.md), [DESIGN §19](../../DESIGN.md#19-implementation-decisions-and-open-questions), [protocol](../../PROTOCOL.md), [historical MVP acceptance](../../MVP_PLAN.md), [N03](../native-private-profiles/tech-design.md), [N04](../native-private-ipc/tech-design.md) and parent runtime ADR. Current `plugins/runtime/bootstrap.mjs` stages hashed payloads outside removable plugin caches. Its format-2 manifest does not authenticate itself; recursive copy and arbitrary trailing argv/environment forwarding are not the new native boundary. Extend that lifecycle, rather than introduce a competing installer.

N05 stays standalone, private and dormant. Windows x64/macOS ARM64 are candidates. Linux/WSL production paths remain unchanged. No Windows/WSL fallback or shared mutable selection, new hub, service/startup installation, identity fallback, idle wake or hook/reconnect download. Active contract 4/schema 6 remain active; reserved 5/7 remain reserved. Native and vendor qualification are separate gates.

## Ownership

| Proposed files / component | Responsibility | Boundary |
| --- | --- | --- |
| Foundation `src/runtime-types.ts`, `runtime-core.ts`, `runtime.ts` | Private `./runtime` facade and selection codec | No production imports |
| Foundation `src/runtime-verifier.h`, `runtime-verifier.cc` | Bounded native manifest/hash verification and staging without Node | Proposed new names |
| Foundation `src/runtime-bootstrap.cc` | Minimal executable sharing verifier, starts pinned Node after verification | Dormant artifact, not installer/global runtime |
| Foundation `src/launch.cc`, `launch-darwin.cc`, `launch-windows.cc` | Fixed child launch and native attempt ownership | No activation, daemon lease or database |
| Foundation `test/runtime*.mjs`, `test/fixtures/runtime-*` | Control/native target fixtures | Test entrypoints/roots absent from production |
| N04 foundation initialization/build/exports/profile bridge/memory lists | Serialized integration of proposed `initialize_runtime` | Wait for reviewed bridge; no concurrent edits |
| N03 PlatformServices / private native record bridge | VerifiedProfile, leases and existing private-record/CAS semantics; proposed worker-only retained read accessor | No synchronous filesystem facade calls on the Node thread |
| N06 | Selection publication, journal/fences, singleton, readiness, migration | Owns first setup and existing activation |

New shared names remain **proposed until review**: `./runtime`, `privateRuntime`, `RuntimeImage`, `LaunchAttempt`, `RuntimeAuthority`, `initialize_runtime`, `ProfileRecordRead`, `read_record_retained`, `ProfileLeaseAuthority`, `ProfileLeaseResult`, `try_acquire_bootstrap_retained`, `release_profile_lease_retained`, `ProfileRecordWrite`, `replace_record_retained` and native bootstrap/verifier files. N04 `ProfileHandle`, `nativeProfileFor`, `retain_profile`, `revalidate`, `scope_snapshot` remain the only profile bridge. Internal RuntimeAuthority retains profile generation, root identity, manifest digest and file identities; JS receives no fd/HANDLE integers. No duplicate factory/init or dependency on framing internals.

## D1. Trust before initial execution

Manifest plus hashes establish integrity only after manifest trust. The minimal native bootstrap is initially trusted through an explicitly approved vendor catalog/install artifact or exact publisher-verified entry. It embeds an allowlist of exact raw-manifest SHA-256 digests and targets. Arguments, env, downloaded metadata and unrelated publishers cannot extend it. Rotation requires a reviewed bootstrap distribution.

Compile the stable approved release public key into the addon first, generate the manifest including that addon, sign the manifest separately, then compile its exact digest into bootstrap. Bootstrap and detached signature are outside the payload closure; neither addon nor manifest embeds its own digest. The final trusted distribution authenticates bootstrap. A running program cannot prove it was not itself replaced: initial trust is an explicit assumption. No new PKI service is required. Exact catalog integrity or publisher/signing/notarization requirements must be qualified per route; unavailable prerequisites block that cell. No certificate identity or host approval is invented here.

The addon independently authenticates manifests using a compiled, approved release public key and detached signatures, never the bootstrap's in-memory pin or an environment assertion. A release maintainer signs exact manifest bytes in the protected release-signing process after payload build. No private signing key belongs in source, consumer artifacts or unprotected CI. This is a **proposed additional offline signing prerequisite**, not deployed infrastructure. Initial trusted bootstrap distribution remains necessary: signatures do not authenticate a malicious already-loaded addon. Direct loading of the authentic addon in the supported standalone Node process still verifies each manifest before minting RuntimeAuthority; loading a modified addon is outside the same-principal threat boundary. Restart reads and verifies persisted signature/manifest anew. No JS constructor, caller digest or record creates authority.

Signature format is fixed 384-byte RSA-3072-PSS, SHA-256/MGF1-SHA-256, 32-byte salt, with no algorithm/key negotiation. Signed message is exact ASCII `KOMMUTATOR-RUNTIME-MANIFEST-V1\n` followed by raw manifest bytes (maximum 256 KiB). Target/format/Node/ABI checks follow signature verification and strict parsing. Bootstrap requires both its exact digest pin and signature; addon requires signature under its compiled key plus the same target/compatibility checks. Native Windows BCryptVerifySignature/PSS and macOS SecKey PSS-SHA256 are proposed implementations; matching cross-platform known-answer/rejection vectors and selected SDK availability are gates. See [Microsoft verification API](https://learn.microsoft.com/en-us/windows/win32/api/bcrypt/nf-bcrypt-bcryptverifysignature) and [Apple algorithm](https://developer.apple.com/documentation/security/seckeyalgorithm/rsasignaturemessagepsssha256).

Key rotation/revocation requires reviewed new trusted bootstrap/addon distributions with an explicit compiled root set; no network key discovery or mutable trust store. Offline installed versions cannot learn revocations automatically, a declared limitation. An old signed selected runtime may remain observable under its existing trust policy but is never auto-downgraded, replaced or activated; unknown/revoked keys in a new distribution yield unsupported-selection. Compromise recovery is a separate reviewed release operation. Compared with bootstrap-only verification and removal of autonomous addon stage/open, signatures add release tooling but preserve independently verifiable private facade operations and restart/cache independence. If protected signing cannot be supplied, narrow that API and re-review; do not ship an unauthenticated fallback.

Verifier links directly into bootstrap and uses OS hashing; it executes no Node, JS, addon or verifier subprocess to validate dependencies. Same source links into addon for subsequent operations. Test roots exist only in a separate compiled test binary/addon. After verification/staging, start exact Node **26.13.0** and verified JS/addon. Pin addon digest/target/Node-API/build identity; ABI compatibility does not authorize replacement. Manifest the complete import/native-library/resource/notice closure, excluding explicit OS system dependencies.

### Initial bootstrap execution boundary

Payload verification is followed by a separate fixed execution boundary, **before any Node or addon load**. The native bootstrap executes only the just-verified absolute bundled Node and the fixed manifested controller `app/native-bootstrap-entry.mjs`, with no caller-supplied Node flags, JS pathname, trailing argv, eval or preload. This controller is a new private packaging entrypoint, not an arbitrary manifest-selected command. Its later N06/lifecycle behavior is separately implemented and reviewed before a production route can use it; N05 fixtures use the separately compiled test grammar. The production manifest grammar requires this exact controller path in addition to the fixed daemon path.

Apply D3's fresh bounded environment, verified runtime cwd, native null-device handle policy and platform loader restrictions to this **first** launch as well as launchDaemon. Do not inherit the invoking process environment. Exclude NODE_OPTIONS, NODE_PATH, LD_*, DYLD_*, npm settings and vendor/session variables; derive only the same documented OS/profile values and minimal runtime-local PATH. Native bootstrap itself must be loaded through the qualified initial trusted distribution/OS loader route: no child environment sanitization can retroactively authenticate a malicious loader injection into bootstrap. The tested Windows DLL resolution policy and macOS signed-image/loader policy must exclude writable search locations; unavailable guarantees block the route rather than claim protection. Later MCP stdio/vendor launch routes need their own reviewed fixed controller/handle contract; this N05 daemon-provisioning bootstrap is not a generic command passthrough.

Bootstrap-specific poisoned-environment tests set NODE_OPTIONS with require/import preload markers and NODE_PATH plus platform loader variables, and demonstrate none execute before the controller. Test hostile cwd/PATH, extra argv/flags and altered controller closure. These tests exercise the native executable's first Node launch, not only launchDaemon inside an already-loaded addon. [Node's option environment](https://nodejs.org/api/cli.html#node_optionsoptions) is a separate execution surface from authenticated payload bytes.

Native entry extends `plugins/runtime` at its pre-Node trust boundary; later packaging invokes it through supported vendor routes. N05 does not switch/install routes. A trusted vendor loader able to verify the closure before Node is a real alternative, but is not established across target cells. Native verification makes the checks independently testable without global Node. See [ADR 001](adr-001-bootstrap-trust.md).

Older bootstrap encountering unknown selected digest returns `unsupported-selection`, never launches its candidate or downgrades. A release may pin several reviewed exact manifests. Missing content never triggers fetch. Fully bundled artifacts are the N05 route; lightweight download wrappers are deferred.

## D2. Immutable bounded staging

Manifest `kom-runtime-v1` is distinct from plugin format 2 and IPC contract. Maximum 256 KiB raw UTF-8; hash exact bytes before parsing. Reject duplicate keys, unknown fields, malformed UTF-8 and noninteger numbers. Fields: format, platform (`win32`/`darwin`), arch (`x64`/`arm64`), nodeVersion (`26.13.0`), releaseVersion, addonAbi, runtimeContract, daemonSchema, entrypoints, sorted files. File fields: relative path, exact size, lowercase SHA-256, executable boolean. Runtime ID is manifest SHA-256, not a self-reported identity. No URLs/commands/env/symlink entries.

Reserve exactly `runtime.manifest.json` and `runtime.manifest.sig` at each source/staged runtime root, outside `files`. Their names (and descendants) are forbidden file-list paths. Copy their exact authenticated bytes through exclusive checked handles, flush them with payload leaves and include their parent in publication durability checks. They count toward metadata/handle budgets, with manifest ≤256 KiB and signature exactly 384 bytes. They are the only permitted non-payload leaves. Open/reuse reads these from the held target directory, checks raw digest against directory/requested digest, verifies signature and target policy, then reconstructs/checks the full closure and rejects any other extra leaf. Cache deletion and restart therefore need no source artifact or implicit trust in a ready marker. Missing/replaced/truncated metadata fails without repair.

Entrypoints are fixed Node (`node.exe`/`node`), bootstrap controller `app/native-bootstrap-entry.mjs` without forwarded arguments, and daemon `app/dist/index.js` with `daemon` mode. Confirm CLI mode before integration. Addon/libraries have exact manifested placement. Separate test grammar permits synthetic child; production rejects it.

Bounds: 4,096 files, 512 MiB/file, 1 GiB total, 16 levels, 240 ASCII bytes/relative path, 8 MiB retained stream buffers/process. Components allow ASCII letters/digits/dot/underscore/hyphen, excluding empty/dot/dotdot, trailing dots, DOS device names including extensions, separators, colon/ADS, drive/UNC and case-fold collisions. Reject duplicates and file/directory-prefix collisions. Unicode absolute profile parents are supported. Reject extra files, hard/symlinks, reparse points, devices and mounts inconsistent with N03 local-filesystem policy. Check arithmetic before allocation.

Treat source directory as untrusted. Traverse native handles; read only listed regular single-link files. Check full parent identity/owner/ACL/mode before and after reading. Stage exclusively into `.stage-<random128>` under verified profile `runtimes`, same supported local filesystem. Apply N03 private permissions and declared executable bits. Stream/hash into exclusive leaves, check EOF size/hash, flush files/directories under N03 platform policy, then verify entire destination. Never dereference recursively.

Acquire existing bootstrap lease nonblocking; no new lease purpose. One stage/profile, two/process, no queue. Default/max 30,000-ms native monotonic deadline, shorten to 1 ms; never renew. Revalidate generation before nonreplacing native directory rename to `runtimes/<digest>`. No independent ready marker establishes trust. Verify/reuse exact existing winner, never merge/overwrite/repair. Identical candidates converge after caller-initiated retry of busy; distinct candidates serialize.

On Windows, before publishing the staging directory, flush and close all staging descendant payload/metadata verification handles. Keep the bootstrap lease, verified parent and the dedicated rename-capable staging-root handle under the qualified sharing policy. Publish without replacement, then reopen the published root, metadata and full payload closure with the retained read-only sharing policy and verify again before minting RuntimeImage. Do not weaken sharing checks or overwrite an existing tree to make rename succeed. Reopen/reverification failure after successful rename reports published-but-unusable uncertainty, not nonpublication; selection stays unchanged. Test actual directory publication with the prescribed handle/share modes, including a deliberately retained conflicting descendant. See [Windows rename rules](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_file_rename_information).

Cleanup removes only unambiguously unpublished temp by retained identity within remaining budget. Ambiguous publication/cleanup retains evidence; no startup cleanup or runtime GC. Cache removal cannot remove copied runtime. Selection stays unchanged. See [ADR 002](adr-002-staging-selection.md).

“Immutable” means private-tree/cooperative immutability, not hardware enforcement. N03 rejects cross-user substitution. Admin or malicious same-principal code can alter its own files; this design does not exclude it. Retained fd freezes neither bytes nor parent names; macOS path spawn is not fd execution. Hash/revalidate immediately before launch and check identities afterward; observed change blocks success, but does not eliminate an undetectable same-principal race. Windows retain read handles denying write/delete sharing on closure where supported through startup and reject incompatible writers; actual target sharing behavior needs tests. Cooperative publishers never modify published trees.

## Facade and selection contract

Proposed `./runtime` exports privateRuntime and types below. Import starts no threads/staging/process. Reject unknown options and forged/foreign/closed receivers; native code repeats bounds/tags. Structural declarations below represent opaque branded runtime objects.

```ts
type RuntimeOptions = { timeoutMs?: number; signal?: AbortSignal };
type RuntimeImage = { readonly digest: string; close(): void };
type StageResult =
  | { kind: 'staged' | 'reused'; image: RuntimeImage }
  | { kind: 'busy' }
  | { kind: 'uncertain'; attemptId: string; digest: string };
type Selection = Readonly<{
  format: 'selected-runtime-v1'; profileId: string; digest: string;
  runtimeContract: number; daemonSchema: number; activationEpoch: string;
}>;
type SelectionResult =
  | { kind: 'missing' | 'busy' }
  | { kind: 'present'; revision: string; value: Selection };
type LaunchResult =
  | { kind: 'busy' }
  | { kind: 'created'; attempt: LaunchAttempt }
  | { kind: 'not-created'; reason: string }
  | { kind: 'uncertain'; attempt: LaunchAttempt };
interface LaunchAttempt {
  readonly id: string;
  observe(options?: RuntimeOptions): Promise<LaunchObservation>;
  close(): void;
}
type LaunchObservation =
  | { kind: 'pending' | 'unknown' }
  | { kind: 'created'; process: Readonly<ProcessIdentity> }
  | { kind: 'exited'; process: Readonly<ProcessIdentity>; exitCode: number | null }
  | { kind: 'not-created'; reason: string };
interface PrivateRuntime {
  stage(profile: VerifiedProfile, sourceDirectory: string,
        options?: RuntimeOptions): Promise<StageResult>;
  open(profile: VerifiedProfile, digest: string,
       options?: RuntimeOptions): Promise<RuntimeImage>;
  readSelection(profile: VerifiedProfile,
                options?: RuntimeOptions): Promise<SelectionResult>;
  launchDaemon(profile: VerifiedProfile, image: RuntimeImage,
               selectionRevision: string,
               options?: RuntimeOptions): Promise<LaunchResult>;
}
```

| Operation | Success / contention | Cancellation, deadline and ambiguity |
| --- | --- | --- |
| stage | staged/reused image; busy before writer work | Before publication submission, cancelled/deadline-expired rejects and may retain only private temporary evidence. After submission, uncertain carries diagnostic attemptId/digest; never retry publication automatically. |
| open | Verified image; resource-limit if reservations unavailable | Read-only cancelled/deadline-expired rejects in any phase; no image or publication claim. Missing/corrupt metadata is corrupt-payload. |
| readSelection | Promise of present/missing/busy | Bounded native worker read; cancelled/deadline-expired rejects in any phase with no accepted selection. Native work/resources remain owned until reaped. Explicit RuntimeError mapping below applies. |
| launchDaemon | created, busy, or proven not-created with fixed reason | Before descriptor mutation, cancelled/deadline-expired rejects. After descriptor CAS submission ambiguity returns uncertain attempt even if child submission has not occurred; observe can prove not-created with reason descriptor-uncertain, without asserting descriptor noncommit. After process submission retain uncertain attempt until actual observation. |
| attempt.observe | pending/unknown/created/exited/not-created snapshot | Closed rejects attempt-closed; snapshot timeout/abort rejects deadline-expired/cancelled, leaving original attempt untouched. |

Stage attemptId is diagnostic correlation, not an observation capability. Explicit reconciliation calls open(profile, digest) to report only the currently verified published tree; success is not proof of the earlier rename's completion/durability, and absence is not proof of nonpublication while native work remains. Same-process native staging remains charged until completion; no second stage begins for that profile meanwhile. Across restart N06/manual recovery owns retained temporary evidence; no N05 attempt-status persistence or automatic repair is promised. This is the explicit staging observation boundary.

ProcessIdentity denotes existing N02 PID/exact birth representation, not a new authority encoding. Close is idempotent. Closed profile/image invalidates future admission; submitted work retains native storage/generation until reaped. Attempt close releases observation interest, never kills daemon. Open fully verifies trusted digest under staging bounds/deadline. Observe is a snapshot (default/max 100 ms, minimum 1 ms), never a wait-until-ready loop or another launch.

### Asynchronous selection and retained-record bridge

`readSelection(profile, options?)` has a 100-ms default/maximum monotonic budget, shorten-able to 1 ms. Its deadline is established before admission/dispatch and includes authority capture, worker scheduling, private-record read/validation and delivery; no phase renews it. At most two admitted selection reads per process and one per profile, sharing the existing two filesystem workers, with no waiting queue. Unavailable profile/read/worker capacity returns busy before dispatch; aggregate handle/metadata reservation failure rejects resource-limit. A completed result awaiting JS delivery still owns its read-operation slot even if its worker becomes available. Launch's mandatory reread uses this same internal path with deadline `min(launchDeadline, now + 100 ms)`, not a synchronous facade call or a new five-second budget; busy/deadline/invalidation prevents descriptor mutation and OS creation.

On the owning JS thread validate arguments/options, reserve operation/metadata/handle credits and call existing `retain_profile` only to unwrap the native tagged receiver and retain an immutable metadata/held-chain snapshot. This operation performs no filesystem/OS queries. Keep the profile scope/generation and native operation storage alive until real completion. Workers never call `PlatformServices.files.readPrivate`, a N-API callback, a JS function or a newly opened path-based profile. All blocking chain/descriptor/record checks execute natively against the retained authority.

Proposed private `profile-authority.h` addition (not a package/JS export), agreed as a compatible name with the N04 bridge owner; it still requires a serialized implementation/review patch owned by N04:

```cpp
struct ProfileRecordRead {
  enum class Kind { missing, busy, present } kind;
  std::string revision;                 // populated only for present
  std::vector<std::uint8_t> bytes;       // populated only for present
};
ProfileRecordRead read_record_retained(
  const std::shared_ptr<ProfileAuthority>& profile,
  std::string_view record_namespace, std::string_view record_key,
  std::size_t max_payload_bytes,
  std::chrono::steady_clock::time_point deadline,
  const std::atomic_bool& cancelled);
```

Only N05 native callers supply the fixed `runtime`/`selected` key and 4-KiB selection bound; no public native handle/accessor reaches JS. Inputs are copied/owned by the operation before dispatch, so string views and cancellation storage outlive the worker. The bridge shares N03's native envelope/name validation, nonblocking writer lock, single-link/private ACL/owner/held-parent checks and revision semantics; it does not duplicate or relax them. Bound the envelope length before allocating payload. The bridge revalidates retained profile/descriptor generation before record access and again after it, under the same bounded record critical section; profile close prevents acceptance but cannot close a handle still used by the worker. Descriptor-validation storage up to N03's existing maximum and the 4-KiB selection/result buffer are explicitly reserved within the aggregate metadata quota. Return missing/busy only from the corresponding N03 observation, never by translating cancellation or unsafe metadata. Bridge errors preserve the allowlisted mapping below, including `profile-unsafe` → `unsafe-path` for the N04 authority adapter.

The accessor checks native deadline/cancellation between filesystem steps; the N05 native deadline owner can reject the public operation without waiting for a blocked OS read. It does not promise to interrupt that OS read or free its worker slot. Retain worker, writer-lock/handle, authority and byte credits through actual completion/cleanup, including after cancel, timeout or JS profile close. Late native completion is cleanup-only and must not publish a successful selection, start launch continuation or resurrect a cancelled request. On-time completion validates the bounded selection codec and profile match on the worker, then queues a bounded completion. The owning event-loop drain checks terminal state, remaining deadline and the authority's nonblocking atomic live-generation check immediately before resolving; it performs no new filesystem revalidation on JS. Profile invalidation rejects profile-closed; timeout/abort rejects deadline-expired/cancelled; only a still-valid timely completion resolves. A JS stall may delay observable rejection, but cannot extend the logical deadline or authorize a late success. No retry or uncertain mutation outcome is introduced by this read-only operation.

### All N03 adoption stays on native workers

The asynchronous boundary applies to **every** N05 N03-backed filesystem/lease operation, not only public readSelection. Keep the synchronous N03 JS facade unchanged and never call it in a Promise executor, JS worker or native worker. Only bounded pure argument/codec preparation, tagged unwrap/metadata capture and nonblocking atomic validity checks run on the owning JS thread. OS reads, locks, validation, flush/publication and handle/lease release run in native worker/cleanup ownership under the original operation budget.

| N05 use | Private native seam / work owner | Deadline and outcome |
| --- | --- | --- |
| stage bootstrap exclusion | Proposed `try_acquire_bootstrap_retained` returns `ProfileLeaseResult` (held with opaque shared_ptr `ProfileLeaseAuthority`, busy, unsafe) | Staging filesystem worker and original 30-second maximum; nonblocking lock attempt, no queue. No synchronous lease facade. |
| stage/open directory authority and verification | Existing retained profile snapshot/held-chain access; `revalidate` and all native verifier tree I/O on filesystem worker | Same absolute stage/open deadline; no filesystem revalidation on JS settlement. Retained lease persists through publish/postchecks/cleanup, including timeout. |
| selection reread | `read_record_retained` above | Shared bounded filesystem worker; standalone 100-ms maximum or smaller remaining launch budget; missing/busy are observations. |
| launch descriptor create-if-absent | Proposed `replace_record_retained` returning `ProfileRecordWrite` (published with revision, conflict, busy, uncertain with attemptedRevision) | Native filesystem worker within existing launch deadline, before OS creation. Reuses N03 writer lock and exact CAS/durability rules. |
| final release of acquired bootstrap lease | Proposed `release_profile_lease_retained` takes its opaque shared_ptr on native worker/cleanup owner | Release only after dependent filesystem operation is actually complete; no unlink or timeout-based takeover. Failure/stall remains charged/uncertain cleanup. |

`try_acquire_bootstrap_retained(profile, deadline, cancelled)` is intentionally bootstrap-only; it cannot mint a daemon/activation lease. `release_profile_lease_retained(lease)` is idempotent, native-worker-only and never exposed to JS. Its ownership remains attached to stage until release actually completes. A logical JS profile close only flips authority liveness and schedules native cleanup; it does not destroy active retained storage or synchronously close these handles.

`replace_record_retained(profile, namespace, key, expectedRevision, ownedBytes, deadline, cancelled)` accepts an optional expected revision (absence means create-if-absent), owned bounded bytes and the same steady-clock/atomic-cancellation contract as read. N05 passes only fixed runtime-launch namespace/validated attempt UUID, no selection write. It shares N03 name validation, held-chain access, writer lock, envelope, atomic publication and postflush checks. Before publication, conflict/busy keep their precise meanings. After publication submission, cancel/deadline/postcheck ambiguity retains attemptedRevision and yields uncertain; an eventual success cannot retroactively authorize launch for a cancelled caller. Native attempts retain that evidence independently of JS observation. Never retry CAS or silently replace expected null with an observed revision. N03 current PreparedPublication includes N-API result preallocation, so the retained worker adapter must split native publication data from JS-result construction in a separately reviewed refactor: allocate revision, bounded native result and attemptedRevision storage before publication. Workers never invoke that N-API preparation. A later JS allocation/settlement failure cannot erase the retained attemptedRevision or imply noncommit; keep uncertain native evidence and credits until safely observed/cleaned. This is required semantic preservation, not permission to duplicate a simplified CAS implementation.

These additions require a serialized private bridge patch by the N04/shared-file owner; they are not present APIs and no bridge implementation is bundled with this design. Schedule stage/selection/descriptor filesystem phases on the existing two N05 filesystem workers with no queue. A launch reserves its own attempt slot, acquires one filesystem phase slot without waiting, releases that worker only after true phase completion, and proceeds to OS creation on a launch worker only if the original deadline/generation/operation state still permits. Failure to obtain required filesystem capacity before any descriptor mutation yields busy and releases clean reservations. After descriptor mutation/uncertainty, never disguise refusal/cancellation as a fresh no-side-effect busy result. Cleanup of a blocked phase retains its occupied worker/leases/handles and charged bytes, rather than growing a hidden cleanup queue. Completed-but-undelivered result metadata stays under existing aggregate quotas.

This is the bounded asynchronous adoption of N03 required by its known-risk contract, not a change to N03's existing synchronous public API. No filesystem-bearing N03 operation is moved onto a JS worker callback by calling that facade; N05's launch reread and its other native record operations must use reviewed retained-native worker paths. The new read accessor is **proposed, unimplemented**; integration waits for qualified N04, and no C++/profile/build source changes accompany this design.

Selection uses N03 `{ namespace: 'runtime', key: 'selected' }`, preserving envelope revision/CAS; codec cap 4 KiB. Exact fields above, UUID profile/epoch, matching profile, lowercase 64-hex digest, positive uint32 contract/schema. Launch rereads selection and compares revision/digest/profile/contracts; missing/busy/stale/unknown refuses. Observation is not activation authorization.

N06 alone publishes via replaceCAS: expected null only after first-setup emptiness under fences; existing profiles require explicit activation. Initialized descriptor is not proof of no state. N05 has no select/activate/repair/rollback shortcut. N03 uncertainty stays uncertain; later revision observation is not durability proof. N06 defines journal/fences and multi-record recovery before enabling product integration.

## D3. Fixed launch and lifetime

Launch default/max deadline 5,000 ms, caller-shortenable to 1 ms, native monotonic before dispatch. Four pending attempts/process, one/profile, no queue. This bounds creation/observation, not readiness. N06 owns full concurrent-launch/readiness deadline and cannot renew this budget by retry.

Only verified absolute Node executes, argv `[absoluteNode, absoluteDaemonJs, 'daemon']`. No arbitrary args, shell or PATH lookup. Proposed private launch descriptor uses N03 namespace `runtime-launch`, key random attempt UUID: profile UUID, selection revision/digest, activation epoch, never credentials or identity assertions. Create-if-absent before OS submission; uncertain publication blocks launch, retaining attempt ID. Presence never proves child creation. N06 must define consumption/reconciliation before activation; no automatic deletion/replay.

Environment is built afresh: runtime-local PATH, verified profile HOME (macOS)/USERPROFILE (Windows), OS-derived Windows SystemRoot/WINDIR, verified private TMPDIR or TEMP/TMP, fixed KOM_NATIVE_PROFILE/KOM_NATIVE_LAUNCH_ID. No env spread, NODE_OPTIONS/NODE_PATH, DYLD_*/LD_*, COMSPEC, npm variables, tokens or session IDs. Reject NUL/malformed UTF-16/oversize values; 16 KiB total UTF-8 equivalent and below 32,767 Windows UTF-16 units. Cwd is verified runtime. Imports resolve inside verified closure or OS system libraries; writable-path library injection fails qualification.

Daemon stdio goes to native null devices. No inherited socket, lease, secret file, stdio pipe, process/job handle. No private Node/libuv access. N06 child reopens verified profile and reacquires activation/lifetime/endpoint fences before state access. Created does not mean singleton/readiness/registration/hub connectivity.

### Windows

Use CreateProcessW with absolute lpApplicationName, tested mutable UTF-16 argv encoding, CREATE_SUSPENDED, CREATE_UNICODE_ENVIRONMENT, CREATE_NO_WINDOW, EXTENDED_STARTUPINFO_PRESENT. Only three dedicated null stdio handles are inheritable; exact PROC_THREAD_ATTRIBUTE_HANDLE_LIST with bInheritHandles=TRUE, then close parent duplicates. All other foundation handles remain noninheritable. [Handle-list documentation](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute) requires this combination.

Parent job membership requires CREATE_BREAKAWAY_FROM_JOB. Never retry without it after denial. Before resume, successful IsProcessInJob(child, NULL) must prove no job, including nested cases. Unknown/remaining job blocks resume; terminate only this still-suspended child by retained HANDLE and observe exit within budget, otherwise uncertain cleanup. Parent outside a job checks actual suspended child too. No kill-on-parent-close job, service/WMI/task bypass. Other wrappers must survive parent exit.

Retain process/thread handles through checks, capture N02 PID/FILETIME, resume once and close thread handle. Creation followed by unknown resume/postcheck/timeout is uncertain, never not-created. No automatic respawn or termination of a possibly running shared daemon. Retain process observation until exit/close. [CreateProcessW](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw), [job rules](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) and [membership query](https://learn.microsoft.com/en-us/windows/win32/api/jobapi/nf-jobapi-isprocessinjob) support this policy. Restrictions yield job-policy-blocked; support remains per qualified cell.

Track `resume-never-submitted` separately from `resume-submitted` under native ownership. Set the latter before invoking ResumeThread, with one serialized cancellation/deadline decision immediately before submission. If cancellation, deadline or any check failure wins while resume was never submitted, terminate only the retained suspended child and retain its process/thread handles and cleanup quota until exit is positively observed. This also covers CreateProcessW returning successfully after the logical deadline. Attempt close cannot abandon this cleanup owner. Termination submission alone is not observed exit; failed or delayed termination remains uncertain cleanup and consumes capacity. While resume submission is unresolved, execution may have begun: preserve observation-only handling without automatic termination or retry. Distinguish that uncertainty from a completed ResumeThread failure: under exclusive ownership of the initially suspended primary thread, an observed `(DWORD)-1` establishes no successful resume by this launcher, so retain suspended-child termination ownership until observed exit, independently of attempt close. An observed prior suspend count greater than one likewise leaves it suspended and takes cleanup, never another resume. A return of one means execution may run; zero contradicts the expected initial count and is uncertain execution, not permission to terminate. If exclusive ownership cannot be established or another resumer is detected, retain unknown observation rather than infer never-executed. Store native completion evidence even after the caller deadline; only definitive never-resumed evidence enables this cleanup. See the [ResumeThread return contract](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-resumethread). These transitions do not report an already-created process as not-created. [CREATE_SUSPENDED](https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags) requires an explicit resume before the primary thread runs; a suspended child must not be left indefinitely merely because the caller's observation closed. Test late creation, cancellation at each pre-resume boundary, cancellation racing resume submission, termination failure/delay, attempt close while cleanup remains owned, observed resume failure followed by close and normal parent exit, and unexpected suspend counts.

### macOS

Absolute-path posix_spawn, never posix_spawnp. Fixed argv/envp avoids shell quoting. Require SDK-supported POSIX_SPAWN_CLOEXEC_DEFAULT, null stdio file actions, reset signal mask/dispositions, POSIX_SPAWN_SETSID and spawn file-action cwd support. Missing selected SDK/OS extensions block this route pending reviewed alternative. Never fork multithreaded Node then execute unsafe C++/JS, or mutate parent cwd. Retain/revalidate identities around spawn; fd is not an executable-handle API.

Capture exact N02 birth; post-spawn failure is unknown. Reserve a reaper slot before spawn independently of public LaunchAttempt interest. One process-wide native registry owns at most 64 exact child PIDs, including closed attempts; it never uses waitpid(-1) or steals unrelated children. A wakeable worker scans registered exact PIDs using waitpid(pid, &status, WNOHANG), at most once per 100 ms, with stop/wake checks between entries. Zero means no status yet, not exit; matching PID with terminal status consumes that status exactly once; EINTR yields to the next wake without busy looping. ECHILD removes reaping responsibility and reports unknown (host may have consumed status), never fabricated historical exit. Other errors retain bounded responsibility with unknown observation, not automatic respawn. A consumed exit is cached only for a still-open attempt; closed attempts release the slot immediately after reaping. Close-attempt drops observation interest but leaves reaping ownership while the parent lives.

The supported macOS route requires exclusive reaping ownership for these native-spawned children: no competing wait/waitpid(-1), no other subsystem registering these PIDs, and no SIGCHLD disposition/flag that automatically discards status. Check observable signal policy before launch without changing it; reject incompatible policy. Qualify the exact pinned standalone Node host together with ordinary unrelated child_process children, demonstrating no competing status consumption. Arbitrary embedding/native modules that install another reaper are outside this route. ECHILD handling is a diagnostic fallback, not a guarantee against competing reapers: after another reaper consumes a child, PID reuse can occur before our next wait. A separate birth check cannot remove that check/wait race. Without exclusive reaping ownership, disable this launch route rather than claim unrelated-child isolation.

This private launch API supports only standalone pinned Node 26.13.0's main environment, not Worker environments, embedded Node hosts or addon hot unload/reload. Main-thread/standalone-route qualification is an explicit support gate; unsupported embedding must not use launch. Registry/reaper owns no napi_env/JS pointers. Environment cleanup closes admission, wakes stop, performs a final bounded exact-PID WNOHANG sweep, joins only the wakeable worker (never a child wait), discards unreaped live-child registry entries and ends before process exit. It neither waits for nor signals live daemons; OS reparenting handles them as the standalone parent exits. This restriction avoids pretending environment destruction inside a continuing embedded process can abandon child reaping safely. Known pending OS creation still follows the separate retained-operation cleanup rule, but ordinary healthy daemon lifetime cannot hold cleanup open. Apple's [waitpid contract](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/waitpid.2.html) documents WNOHANG, exact-PID selection and reparenting; target tests must establish this supported-route teardown behavior. Parent exit does not intentionally signal/kill daemon or pass wrapper leases. Actual terminal/session behavior needs host tests. [Apple spawn manual](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/posix_spawn.2.html) defines base API; [SDK source](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/spawn.h) is reference, not evidence of selected SDK availability. See [ADR 003](adr-003-native-launch-lifetime.md).

## Cancellation and resource ownership

Static RuntimeError codes: cancelled, deadline-expired, attempt-closed, invalid-argument, invalid-receiver, profile-closed, unsupported-platform, untrusted-manifest, invalid-manifest, unsafe-path, corrupt-payload, resource-limit, selection-mismatch, unsupported-selection, io-unavailable. Expected contention is busy. Proven OS refusal before creation is not-created with fixed reason. Diagnostics contain phase/reason/digest/platform/elapsed/attempt ID, never env/credentials/input JSON/private paths. MCP stdout stays protocol-only.

For all N03-backed native operations, including asynchronous readSelection, preserve only allowlisted RuntimeError codes (`invalid-argument`, `invalid-receiver`, `profile-closed`, `resource-limit`, `io-unavailable`). Map `unsafe-profile`, `unsafe-record` and the retained-authority adapter’s `profile-unsafe` to `unsafe-path`; `invalid-record` and `record-too-large` to `selection-mismatch` for selection/launch-descriptor records; `environment-unavailable` and `unsupported-filesystem` to `unsupported-platform`. Unexpected native exceptions map to `io-unavailable`, without forwarding arbitrary messages or paths. Missing/busy/uncertain N03 result variants remain outcomes, not translated errors or evidence of noncommit. Selection codec shape/version failures use `selection-mismatch`; an unsupported trusted selected payload uses `unsupported-selection`. These mappings make the operation table and closed public error union authoritative.

State progression is validated → reserved → native-submitted → observed-complete. For potentially publishing/launching work, timeout/abort after the relevant submission becomes uncertain until explicit observation, never a new submission. Read-only open/readSelection instead reject cancellation/deadline without accepting late data; their retained native cleanup remains charged. Before dispatch abort proves no operation side effect. Rename may publish and creation may succeed after deadline, including when PID is not yet known. Abort suppresses success after logical deadline, not kernel effects. Late completion stays under original attempt. Absent process now does not prove it never ran.

### Retained-resource quotas

Reserve quotas before accepting native work or minting public objects. Process-wide maxima are 32 live RuntimeImage facades, 8 distinct image backings, 128 retained LaunchAttempt objects (including completed observations), 64 child reaper slots, 8,192 N05-owned OS handles/fds and 64 MiB metadata (including parsed manifests, identity/path tables, result queues and cached exit observations), separate from 8 MiB streaming buffers. Metadata allocations use checked byte accounting, not estimated JS object counts. Shared backing is keyed by profile identity/generation plus exact manifest digest, retained only for matching live generation; each facade consumes its own object slot. Backing sharing never skips verification/revalidation required by a new open or launch. File-handle reservations include full manifest closure plus parents/temporary/launch handles before pinning; insufficient OS or N05 capacity fails resource-limit, even for an otherwise valid maximum-size manifest. Limits are ceilings, not guarantees that the OS allows that many handles.

Worker completion releases worker capacity, not retained image/attempt/handle capacity. Image close drops one facade reference; backing/handles remain charged while another facade or operation holds them. Completed attempts retain a bounded result and any needed observation handle until explicit close/finalization; close releases public interest after pending native references settle. Windows process handles may close after caching terminal exit; live observation close closes only its handle and never kills the process. macOS reaper slots remain charged independently until terminal status/ECHILD or standalone-process teardown. Finalizers are a backstop, not required for callers to regain capacity: tests use explicit close. No unbounded strong-reference cache or implicit LRU eviction of live capabilities. Foreign/closed generations cannot free another object's credits.

Two filesystem workers/four launch workers, no unbounded queues. Slots/handles/bytes/callbacks remain charged until actual reaping; timeout cannot free capacity for unlimited replacements. Native shared pointers/generations survive JS close. Bounded nonblocking TSFN carries fixed-size results; undelivered completions stay charged. Pending work keeps Node referenced through settlement/cleanup; idle observational attempts do not keep wrapper alive. Reaper detachment never signals child.

Async Node-API cleanup closes admission, aborts callbacks, stops the wakeable reaper as above and drains submitted native-operation ownership without JS-thread blocking worker join. It does not drain live child lifetimes. Permanently blocked kernel work may prevent clean teardown; retain memory safely and expose through outer-process deadlines. No automatic retry of publication/CAS/launch or uncertain application work. No receipt/replay/board/transaction changes.

Before implementation amend DESIGN §19 for staging ambiguity, launch descriptor/attempt and retained observation. This prerequisite does not activate contract/schema. N06 owns reconciliation/startup authorization; attempt record cannot authorize old-schema restart/migration.

## Traceability and validation

| Parent requirement / goal | N05 contribution; remaining owner |
| --- | --- |
| R1 / G1 | Native substrate; message/vendor qualification remains integration |
| R2–R3 / G2, G7 | No identity/env guessing; CLI binding/shared project opt-in remain integration |
| R4–R5 / G3 | Bundled runtime, trusted bootstrap, actionable failures; real onboarding remains vendor gate |
| R6 / G4 | Independent lifetime/evidence and asynchronous selection under remaining deadline; N06 owns singleton and full readiness deadline |
| R7 / G5 | Profile-local selection, no fallback; Windows/two-WSL coexistence remains acceptance |
| R8 / G6 | Private-tree checks, bounded parser, no inherited secrets; second-account gate |
| R9–R10 / G6 | Stage-only update, revision checks, uncertainty; N06/N07 own recovery |
| R11 / G1–G7 | Versioned evidence plan; no Linux-to-native qualification inference |
| R12–R16 / G7 | No shared admission/consent/receipt changes; N11/N12 retain these requirements |

| Required corpus | Positive evidence |
| --- | --- |
| Trust | Changed/unknown/duplicate-key manifest, valid/invalid detached signature, wrong signing key/domain/target/salt/length, forbidden caller/env trust override, wrong publisher route, forged test root, platform/Node/addon mismatch and corrupt dependency. Bootstrap tests require rejection before payload Node/addon execution. Direct authentic-addon and process-restart tests require rejection before RuntimeAuthority creation, publication or child launch; they already execute inside Node/addon. Accepted bundle executes with Git/compiler/global Node absent. |
| Staging | Every bound at/over limit, overflow, Unicode parents, DOS/case/ADS/prefix collisions, link/reparse/mount/source swaps, second-user denial; fault before/after rename/flush preserves uncertainty/evidence and selection. |
| Concurrency/cache | Identical/different candidates, lease contention, verified winner reuse, corrupt winner untouched, cache deletion plus fresh-process open/execution from staged runtime; reserved metadata missing/truncated/replaced/extra-leaf rejection. |
| Selection/descriptor | Missing/busy/stale/wrong profile/digest/contracts, malformed record, uncertain N03 write, existing profile with state; zero N05 selection writes, zero launch after ambiguous descriptor publication. Native barrier blocks selected-record I/O while an independent JS heartbeat progresses; deadline/abort rejects without releasing occupied native credits. Release barrier and prove no late selection/launch success, exact cleanup capacity recovery, and profile close/replacement rejection. Exercise delayed JS completion, exhausted worker/read/metadata quotas and launch reread consuming only its remaining budget. Equivalent native barriers on stage lease acquisition/release, directory revalidation and launch descriptor CAS prove JS progress, retained lease/worker ownership and uncertain postpublication evidence without auto-replay or OS launch. |
| Launch | Actual argv/env/cwd/handles for spaces, quotes, backslashes, Unicode; poisoned PATH/NODE_OPTIONS/loaders, credentials and inherited sentinel denial; swaps at each boundary within stated threat model. |
| N17 Windows | No job, allowed/silent/denied breakaway, nested job, query denial, suspended cleanup timeout, resume failure, Unicode and exact FILETIME. Still-jobbed child never reaches fixture; accepted child survives parent exit; standard second-user ACL denial. |
| N18 macOS | Actual ARM64/SDK extensions, null stdio/fd isolation/session/signals/cwd, parent exit, trust/quarantine denial, birth and exact-PID WNOHANG reaping, Unicode, second-user denial. Positive child-start witness then parent normal exit (no forced kill) while child survives; close-attempt then child-exit reaping; unrelated-child status untouched; ECHILD unknown; Worker rejection. No fd-exec claim. |
| Lifetime/memory | Cancel during hash/copy/rename/create/resume, blocked kernel deadline, profile/image close, callback allocation failure, addon cleanup/load orders; explicit N05 sanitizer execution and phase witnesses. Sequential successful opens/launches reach live-object/handle/metadata quotas even after workers finish; explicit close and actual reaping recover exact capacity without affecting other handles. Import-only/failed-operation normal exit and healthy-daemon parent exit separate from blocked-kernel limitation. |

Implementation toolchain: Node 26.13.0/pnpm 12.18.0. Run `pnpm -r build`, `pnpm -r typecheck`, `pnpm -r test` in that order, `pnpm release:check` for packaging, standalone foundation build/typecheck/tests and N05 native target fixtures. No tests solely for documentation. Record exact OS/SDK/compiler/Node/addon/bootstrap/payload hashes, policy, commands, witnesses/results in `spikes/RESULTS.md`. Hosted native primitives do not substitute for vendor installation/lifetime.

Open gates: independent review; shared-name agreement; reviewed N04 bridge; exact SDK/OS extensions; authenticated bootstrap distribution, protected offline manifest signing and publisher/trust-root configuration; standalone main-environment/reaper teardown qualification; implementation/security/memory review; actual Windows/macOS/vendor execution. Day-long delivery, physical subnet allow/deny and unattended hub reboot remain open. None were executed by this documentation work.
