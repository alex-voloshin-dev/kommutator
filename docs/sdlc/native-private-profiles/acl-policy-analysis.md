# Native ancestor ACL compatibility — analysis, not an approved amendment

This note records the policy gap exposed by actual CI. It changes no admission rule and
is not ready for implementation. The current approved design conservatively rejects every
Linux extended access/default ACL and every nonempty macOS extended ACL throughout the
verified chain, including ancestors.

## Observed cases

On Ubuntu CI, `/home` is root-owned mode 0755 with a default ACL granting the runner rwx
on newly inherited children. The selected `/home/runner` access ACL has no named entry and
mode 0750; the fresh profile leaf is 0700. Default inheritance alone does not grant a right
on the already existing parent, but the current policy still refuses its presence.

On macOS CI, `/Users/runner` has mode 0750 and `everyone deny delete`. That deny entry does
not grant a second principal write access, but allowing deny-only ancestor ACLs would differ
from the current all-ACL rejection rule. The failed empty-leaf probe is a separate API
interpretation issue; accepting deny entries would not explain or repair that failure.

## Options requiring review

1. Keep strict rejection. It is easy to audit and remains fail-closed, but these real default
   chains are unsupported. A safe prepared temporary chain cannot qualify default installation.
2. Distinguish existing-ancestor access from inheritance templates. On Linux, parse/validate
   access and default ACLs separately and analyze effective rights under the ACL mask. Verify
   every selected child independently. On macOS, parse all ACE types, inheritance/application
   flags, principals and deny/allow effects before deciding whether an ancestor can permit
   replacement of the selected next component. Unknown forms must remain refusal.
3. Choose another explicit profile root through trusted setup while keeping the policy.
   This can be a compatibility route only if the real installation path is reviewed and
   qualified. It must not become silent relocation, permission repair or cross-environment use.

Any amendment must specify exactly which ancestor access/deletion/inheritance rights are
safe, preserve strict final-directory/file ownership and privacy, retain handle-relative
revalidation and no-follow rules, and add real second-principal substitution/read fixtures.
No administrator or same-account hostile-mount guarantee should be invented. Until review,
the Linux default-ACL and macOS deny-ACL cases remain blocking qualification evidence.
