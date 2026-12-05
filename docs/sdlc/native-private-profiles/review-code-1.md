# N03 source review — round 1

Verdict: changes. All reviewers completed before the engineer began fixes. This record
retains the original findings, including failures; no original test or policy is weakened.

## Internal correctness and security lenses

- **Major:** Darwin `acl_get_entry` returns zero when it retrieves an entry. The implementation
  interpreted zero as an empty ACL, admitting nonempty ACLs and refusing empty ACLs. Correct
  the platform-specific semantics, distinguish errors from valid empty ACLs and exercise
  actual empty, allow and deny fixtures without relaxing the conservative ACL policy.
- **Major:** `publication(publish(...))` assembled the NAPI reply after durable mutation.
  Allocation failure or inherited prototype setters could throw an ordinary error and lose
  the attempted revision. Preconstruct revision and all result variants before mutation,
  define own data properties, and perform no fallible NAPI assembly after commit. Add
  deterministic preallocation-fault and prototype-setter tests.
- **Moderate:** N03 `release` ignored close/CloseHandle errors. Explicit operational cleanup
  must check failures and preserve uncertain publication; destructors remain nonthrowing
  fallback only. Add fault coverage before and after publication and for lease release.

The internal reviewer verified the Linux mount-ID-to-mountinfo binding as correct; no
change to its filesystem allowlist was requested.

## External lens

The engineer read the completed log at
`~/.local/state/kommutator-maintenance/dec04-native-clients/native-profiles-source-external.log`.
Its verdict was changes, confirming the Darwin ACL major finding. Apple's
[manual](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/acl_get_entry.3.html)
and [implementation](https://github.com/apple-oss-distributions/Libc/blob/main/posix1e/acl_entry.c)
were consulted: successful retrieval returns zero; an exhausted, validated ACL with the
valid FIRST_ENTRY selector returns -1/EINVAL. A successful ACE of any kind remains refused.

## Observed native CI failures

Both runs [47466827829](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47466827829)
and [47466834818](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47466834818)
failed all three native jobs for the initial candidate. Logs were read before editing:

- Windows stopped before C++ compilation at the generated `release.ts` exact-byte check.
  Existing logs contain no raw/EOL evidence, so CRLF conversion is a hypothesis until the
  added read-only tracked/raw/normalized digest diagnostics execute. No version content is
  automatically regenerated and the checker is unchanged.
- Linux passed 19 of 20 N03 tests; only the actual default-home ancestor-chain test refused
  with unsafe-profile. Existing logs omit the precise ancestor's mode/ACL. Added bounded
  fixture metadata diagnostics retain that evidence; the default-home case stays blocking
  if the runner's chain violates the reviewed policy.
- macOS compiled but most N03 tests refused with unsafe-profile, including prepared temp
  fixtures. The reviewed ACL defect explains a concrete invalid check; corrected execution
  must still distinguish any additional real default-chain incompatibility.

Local first-candidate success did not qualify these OS/default-path cases. The failures are
retained separately from successful repository release gates and are not erased by reruns.
