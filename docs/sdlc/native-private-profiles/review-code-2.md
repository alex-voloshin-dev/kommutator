# N03 source review — round 2

The parent orchestrator reported approval from the independent correctness, security and
external lenses for source `3a4efa8d5c04d99eb0b4ab9fe8ce1f7c533c46db`. This is source
approval, not native qualification. The original findings remain in review-code-1.md.

The source fixes preallocate publication replies and their revision using own data properties
before mutation, use checked operational closes with nonthrowing fallback destructors, and
preserve uncertainty through initialization cleanup. Deterministic regressions cover both
initialization and CAS, native result construction, inherited prototype setters, pre/post
publication closes and descriptor conflicts. The ordered workspace gates passed 1,096 tests;
native build/typecheck and the final focused 23-profile-test run passed locally.

The earlier 37/38 native run and focused concurrency diagnostic are preserved under
`~/.local/state/kommutator-maintenance/dec04-native-clients/n03-round2/`. One concurrent
initializer exhausted its existing retry limit; the focused run passed. Differing neighboring
test durations do not establish a cause. No assertion or retry limit was weakened.

## Subsequent target evidence

Native runs [47468634171](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47468634171)
and [47468638644](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47468638644)
remain red. The parent retained full per-platform diagnostic logs in the same permanent
state directory; the engineer read them before preparing the bounded diagnostic follow-up.

- **Windows:** the checkout reports `core.autocrlf=true`, 101 working bytes and two CRLF
  pairs versus 99 tracked bytes. LF-normalized bytes equal both the tracked and generated
  content. This proves checkout conversion, not generated-version drift. The follow-up sets
  Git's command-scope `core.autocrlf=false` through the job environment before checkout. It
  changes neither global user configuration nor generated release content/checker logic.
- **Linux:** 22/23 profile tests pass. The actual-home case rejects `/home`, which has a
  default ACL naming runner with rwx; its ordinary access mode is 0755. The current policy
  rejects every extended/default ACL. The gate stays blocking; accepting selected defaults
  would require a separately reviewed policy amendment.
- **macOS:** 23/24 tests fail, including the leaf-only explicitly-empty ACL probe. The
  default home also carries `everyone deny delete`. Raw ACL getter/validation/entry errno
  and filesec property-presence values are not yet observed, so the follow-up adds a separate
  read-only diagnostic executable. It inspects controlled empty/allow/deny leaf cases and
  their exact ancestors, plus the actual-home chain. No second speculative ACL fix or
  relaxation of the all-ACL rejection rule is included.

The new diagnostic is not linked into the addon and cannot authorize a profile. It reads
only metadata for known fixture chains, emits bounded numeric API results, and changes ACLs
only on newly created disposable leaves. Existing home/temporary ancestors and all user
configuration remain untouched. Ordinary/default-home tests continue to execute unchanged.
