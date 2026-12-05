# N03 design review — round 2

Verdict: approve, with two minor clarifications incorporated before handoff. This approves
the design only. No implementation, native qualification or runtime activation is claimed.

## Independent reviewer

The parent orchestrator independently approved the round-2 design. It also noted that the
conservative macOS extended-ACL policy may reject deny-only ACLs on real default ancestors.
The design now requires actual default-chain target fixtures and explicitly retains that
unobserved usability gate; no security policy was silently relaxed.

## External reviewer

The parent reported exit 0 and approval; the engineer read the retained log at
`~/.local/state/kommutator-maintenance/dec04-native-clients/native-profiles-design-external-round2.log`.
The external verdict was approve with these minor findings:

- Host-prefix normalization must ensure an initial alphanumeric character. Inputs `!Laptop`
  and `_laptop` could otherwise violate FreshNativeHostId. The revised exact order strips
  leading nonalphanumeric characters, truncates, applies the empty fallback and validates the
  complete generated host against N01 before publication. Corresponding fixtures are required.
- Windows daemon locking must use N02's offset 0, length 1 exclusive nonblocking byte range.
  The design now states exact flags/range and requires bidirectional N02/N03 contention tests
  in both the same process and separate processes.

## Disposition

Both findings were verified against the draft and N02 source, then corrected. The exact
accepted persistence/recovery contract is recorded in DESIGN §19 before source changes.
The original findings are retained in review-design-1.md as requested by the orchestrator.
Schema read-back validates the artifact; `review-decision --verdict approve --iteration 2
--gate-green yes` returned `proceed`, and the artifact's handoff field was then updated.
The subsequent read-back reports `ready: true`. Legacy migration remains deferred;
there are no source changes or tests for documentation-only edits.
