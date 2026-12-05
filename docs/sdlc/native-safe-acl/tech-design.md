---
type: tech-design
feature: native-safe-acl
status: draft
review_decision: proceed
date: 2026-12-04
decisions:
  - "A1: Admit two bounded ancestor-only ACL forms while retaining strict private-object checks."
components:
  - Linux held-handle default ACL classifier
  - Darwin held-handle single deny-entry classifier
  - Native policy and second-account fixtures
risks:
  - "R1: Narrow exceptions still reject usable profiles; retain explicit refusal and operator-selected alternate paths."
  - "R2: Parser mistakes can widen access; reject unknown structures and require adversarial native fixtures."
  - "R3: Darwin absent-ACL admission needs its independently verified API fix; policy exceptions must not substitute for that fix."
  - "R4: Inherited ACLs can change child permissions; validate every selected child independently and retain private-object ACL refusal."
---

# Native ancestor ACL amendment

This is a proposed amendment to [N03](../native-private-profiles/tech-design.md), based on
the approved [desktop-platform-clients PRD](../desktop-platform-clients/prd.md). The parent
orchestrator verified its handoff readiness; no feature-local PRD exists. The assumed goal
is to admit narrowly recognized ancestor ACLs without giving another unprivileged principal
access to private state or substitution authority. Independent internal and external
round-2 review approved this design with no findings; see [review round 2](review-design-2.md).
Record the accepted amendment in DESIGN §19 and reconcile N03's policy text before changing
behavior. Design approval is not implementation or target qualification.

The [protocol boundary note](../../knowledge/protocol-and-boundaries.md) keeps filesystem
identity separate from IPC/hub authorship. The [Windows/WSL decision](../../knowledge/windows-wsl-daemon-isolation.md)
requires independent environments; ACL compatibility cannot introduce shared-state discovery.
Windows DACL policy, filesystem allowlists, native API, CAS, receipts, replay and uncertainty
contracts remain the N03 contracts. There is no schema, wire or configuration change.

## Evidence and limits

The retained `n03-round2/ci-linux-diagnostic.log`, lines 268–271, shows a private test leaf
0700, `/home/runner` 0750, `/home` 0755 and `/` 0755. Only `/home` shows a default ACL,
including a named `runner:rwx` entry; its current access entries are ordinary mode entries.
The existing classifier rejects the presence of that default ACL. The evidence supports
distinguishing a directory's inheritance template from current access authority. The numeric
UID is obtained from the held object's native ACL, never trusted from the displayed name.

The macOS probe at source `8f82a25`, run `47469421784`, observed absent ACLs returning
null with `ENOENT`; independent held-descriptor metadata reported no ACL present. Explicit
allow/deny controls returned valid ACL objects and successful first-entry retrieval. The
existing refusal of absent ACLs is a separate API-handling defect under correction. The
home's `everyone deny delete` entry is a distinct policy case. This amendment does not
replace the absent-ACL fix. Before implementing the exception, native controls must also
establish permission sets, flags, qualifier bytes and end-of-list behavior. The retained
observations are `n03-round2/macos-8f82a25-acl-observations.json`; they do not qualify the
proposed policy or all accessor semantics.

## Boundary and component roles

An **ancestor** is a held directory before the final profile directory, including the root.
The **private objects** are the final directory and every record, descriptor, lock and temp
file. The classifier receives this role explicitly; directory type alone is insufficient.
All existing owner/mode checks run first and remain mandatory. No denial ACE compensates
for a writable ancestor. Existing root-owned sticky-directory handling remains unchanged;
it does not exempt an ACL from this amendment's rules.

| Object | Linux | macOS |
| --- | --- | --- |
| Ancestor current access | Existing rejection of extended access ACLs | Empty ACL or the exact single deny entry below |
| Ancestor inheritance | Absent default ACL or bounded template below | No inheritance flags in the admitted entry |
| Private directory | No extended access or default ACL | Empty extended ACL only |
| Private regular file | No extended access ACL; unexpected default ACL is refusal | Empty extended ACL only |

This deliberately does not implement general effective-permission evaluation. Native reads
use held handles, no shell or name-service lookup. Acquisition, every revalidation and
publication postchecks apply the same classifier. Existing no-follow, link-count, ownership,
identity, filesystem and parent-replacement checks remain mandatory. New files still receive
0600 at exclusive creation and are checked before data use; no ACL stripping or chmod repair
is introduced. No directory is created by N03.

## Linux ancestor default ACL

A default ACL describes initial permissions of newly created children, rather than access
to the directory itself. Linux applies the creation mode to inherited access permissions;
the ACL mask bounds named users and group entries. These distinctions motivate the limited
exception, not a general ACL acceptance rule. [Linux ACL contract](https://man7.org/linux/man-pages/man5/acl.5.html).

Only `system.posix_acl_default` on an ancestor is eligible. Read it with held-descriptor
`fgetxattr`, bounded to 4,096 bytes and 64 entries. `ENODATA` means absent; other query errors,
oversize, growth between size/read calls or malformed values refuse without retry. Require
the Linux version-2 xattr encoding, exact entry widths, valid tag ordering, no trailing bytes,
and only permission bits 0–7. Require exactly one owner, owning-group and other entry, at
most one mask, and a mask whenever named entries exist. Require unique base tags and unique
`(tag, numeric qualifier)` pairs for named entries; distinct root and current-user `ACL_USER`
entries are allowed (one entry if the effective UID is root). Reject invalid UID/GID
encodings and unknown versions/tags. A present zero-entry ACL is refused.
Base entries must carry the format's undefined-ID sentinel; named entries must carry real
numeric IDs. Inspect all entries, including mask-hidden entries.

The additional policy is deliberately stricter than arbitrary valid default ACLs:

- Owner entry may contain any rwx subset; it is a template for a future child's owner.
- Named user entries may identify only UID 0 or the current effective UID; any other UID is
  refused even if masked to zero. These entries may contain any rwx subset.
- The owning-group and other entries may contain only read/search, never write. Named group
  entries are refused, regardless of their current membership or mask.
- The mask may contain any rwx subset; it does not itself grant rights. Do not compare these
  template bits with the ancestor's current mode bits or treat them as current grants.

For the selected existing chain, the proof is simple: the accepted template adds no current
access to its ancestor, and every child is separately admitted under its current access and
role checks. If a child inherited an extended access ACL or the final directory has a default
ACL, this amendment still refuses it. Thus the new branch neither relies on permission
masking to accept private files nor promises compatibility with every inheriting installation.
Future acceptance of masked inherited access entries would require a separate reviewed policy.

## macOS ancestor deny entry

Accept either the correctly verified empty ACL or **exactly one** ACE with all of:

- Tag `ACL_EXTENDED_DENY`.
- Permission set exactly `ACL_DELETE`; no additional known or unknown bits.
- Qualifier equal byte-for-byte to the well-known everyone GUID
  `ABCDEFAB-CDEF-ABCD-EFAB-CDEF0000000C`.
- Zero entry and ACL-level flags, including no inherited, file/directory-inherit,
  inherit-only, propagation or deferred-inheritance flags; unknown flags also refuse.

The GUID is checked as bytes, not localized text or a directory-service name. Apple's
qualifier API returns GUID storage for extended entries; its kernel identifies this exact
well-known everyone value. No private kernel API is called by the addon.
[Qualifier API](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/acl_get_qualifier.3.html),
[well-known GUID definition](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/kern_credential.c).

This ACE can only withhold deletion; it cannot supply access missing from the retained
mode checks. Multiple entries, a different principal, additional denial rights, any allow
entry or any inheritance flag are refused. There is consequently no deny/allow ordering
algorithm and no reliance on an earlier deny cancelling a later allow. Order-swapped mixed
lists are both rejected. Private objects continue to reject even this deny-only form.

### Complete permissions and flags verification

`acl_valid` is only a structural prerequisite; it does not prove unknown-bit absence.
Require successful `acl_get_permset_mask_np(entry, &mask)` and exact full-mask equality to
`ACL_DELETE`. Checking individual known permissions is insufficient. Apple's accessor
returns the complete stored permission mask. [Permission accessor implementation](https://github.com/apple-oss-distributions/Libc/blob/main/posix1e/acl_perm.c).

For flags, use bounded external serialization through public APIs, without casting opaque
objects or decoding their private layout. Construct a fresh reference ACL using `acl_init`,
`acl_create_entry`, `acl_set_tag_type`, `acl_set_qualifier` and the permission setters for
the one permitted ACE. Explicitly clear both ACL-level and entry flagsets using
`acl_get_flagset_np` and `acl_clear_flags_np`. Do not derive the reference by filtering the
observed ACL or by text conversion. Check every accessor/setter return.

Require `acl_size` for observed and reference ACLs to return the same positive size at most
4,096 bytes. Allocate separate zeroed buffers, require `acl_copy_ext` to return exactly that
size for each, and compare all returned bytes. Any mismatch refuses. Construction/enumeration
must establish exactly one entry before serialization. The reference is memory-only and
never written to a file. Free both ACLs and qualifier storage on every path.

Apple's external serializer zeroes the output and exports the complete ACL flags, rights and
entry flags outside the ACE-kind field; import separates the ACE kind from flags. Thus
unknown semantic flag bits survive serialization and differ from the constructed reference.
The separately verified tag rejects other ACE kinds. No assumption about opaque `acl_t`
memory bytes or padding is used. [External serializer and importer](https://github.com/apple-oss-distributions/Libc/blob/main/posix1e/acl_translate.c),
[flag accessors](https://github.com/apple-oss-distributions/Libc/blob/main/posix1e/acl_flag.c).

This is a target-qualified use of public APIs, not a promise about every future libc.
Missing APIs, failed calls, unstable serialization, changed sizes or failure of the unknown-bit
controls below refuse this exception. Do not fall back to checking only named flags or to
`acl_to_text`. Target evidence must record the SDK/libc/OS version and the source revision
used to verify serializer preservation. An unavailable proof leaves the ordinary strict
refusal path in force.

Bound retrieval to 4,096 encoded bytes and enumeration to 64 entries; the acceptance limit
is one ACE. Where the OS API allocates before returning a size, the bound applies immediately
after retrieval and before per-entry work; no claim of preallocation control is made. Validate
the native ACL and check all accessor/free results. Empty enumeration is accepted only under
verified target API semantics, not a broad `EINVAL means empty` shortcut. The raw probe and
its exact OS/SDK/runtime versions must settle this independently of the policy exception.

## Refusal, alternatives and integration

The default result remains fixed-code `unsafe-profile`/`unsafe-record` refusal, without raw
ACL or principal data in normal diagnostics. Trusted setup can explain that an ancestor or
private object has an unsupported permission policy and offer an explicit alternate local
profile selection. It must not suggest weakening a home ACL, migrate existing state, mint a
replacement identity, select a path automatically or conceal the original failure. N03's
explicit-path API requires no new option or override.

Keeping blanket refusal would minimize parsing but reject the demonstrated Linux ancestor
template and the reported Darwin deny-only form; it remains the fallback for every other
case. General effective ACL evaluation would cover more installations, including harmless
masked access ACLs, but adds group membership, mask and ordered-ACE semantics unnecessary
for these cases. Accepting every default/deny ACL is also broader than the observed need.
The chosen two exceptions preserve the private-object boundary with less added policy.

## Controls and gates

Future behavior tests must cover the following before qualification:

- Linux: the observed ancestor template with numeric current UID; absent ACL; unknown or
  duplicate tags/IDs, bad version/length/order/mask, oversize, read failure and read growth;
  named second-user and group templates; group/other write; all refused private-object
  default/access ACLs, including entries whose effective permissions are masked to zero.
- Linux inheritance: create a disposable child under an admitted default template and verify
  its resulting access/default ACL independently. N03 must refuse a resulting unsupported
  selected child; it must never assume ancestor acceptance authorizes the child.
- Darwin: raw empty-ACL positive control before policy tests; exact single everyone deny
  delete accepted only on ancestors; allow, mixed and reversed ACE order, unknown qualifier,
  additional permissions, inherited/inherit-only/propagation flags and multiple ACEs refused.
  The same deny entry on the private directory/file remains refused.
- Darwin unknown bits: in the separate test addon, construct the permitted in-memory ACL,
  then use public `acl_add_flag_np` to add one otherwise unknown bit to the ACL-level flagset
  and, independently, to the entry flagset outside the ACE-kind field. For each, require
  successful mutation, changed `acl_copy_ext` bytes, and classifier refusal; merely querying
  known flags or having the mutation API reject the bit is not a passing classifier control.
  Also inject an additional unknown permission bit into the full-mask comparison helper in
  the test-only build and require refusal. This verifies numeric mask rejection without
  claiming the kernel stores unknown rights. Keep ordinary real-file allow/deny/permission
  fixtures as a separate OS gate. These controls never modify an opaque ACL's memory layout.
- Both: retain mode, link/reparse, ACL-mutation, held-parent replacement, CAS and uncertainty
  controls. After admission, mutate a retained ancestor to an unsupported ACL and require
  refusal before data access/publication; do not repair it.
- On actual target accounts, attempt private record/lock/descriptor reads and directory/leaf
  substitution as a second unprivileged user. Verify denial by OS operations as well as
  addon rejection. A same-account synthetic test or inaccessible wrong-owner directory is
  insufficient. Retain exact OS, compiler, runtime and fixture ACL evidence.

Review approval authorizes implementation planning only. Implementation must run native
control fixtures and ordered workspace build/typecheck/test; Windows regression fixtures
verify unchanged behavior. Actual Linux/macOS default-chain and second-account gates remain
separate from parser tests. Existing macOS failures, the retained N03 concurrency failure,
day-long, reboot, subnet and client qualification gates are not closed by this amendment.

## Requirement trace and residual risks

| Parent scope | Treatment |
| --- | --- |
| G4 / R6 | Keep daemon/writer lease ownership and lock-file checks unchanged |
| G5 / R7 | Keep environment and filesystem exclusions; no Windows/WSL fallback |
| G6 / R8 / A6 | Ancestor-only exceptions plus strict private-object checks and second-account gates |
| G3 / A3 | Preserve actionable refusal and explicit alternate profile choice; setup UI remains later work |
| G1, G2, G7 and remaining G3/G6 work | Deferred to parent tasks; no network, conversation, shared-source, installer or recovery behavior added |

R1 is mitigated by explicit refusal and operator selection, not expanding policy on demand.
R2 is mitigated by bounded native parsing, unknown-form refusal and independent reviews.
R3 requires the separately reviewed and target-tested Darwin admission fix; a changed policy
is not a substitute for fixing API misuse.
R4 is mitigated by checking every existing child and refusing inherited private-object ACLs.
No support claim follows until versioned target evidence establishes the intended behavior.
