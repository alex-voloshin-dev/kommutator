# Narrow fixture secret-scan exception

The first PR #55 secret scan (run 46935414463) failed with three generic-api-key
findings introduced in commit 643a43a. All three refer to the same deterministic
16-character hexadecimal sequence in two isolated test files:

- `packages/hub/test/phase-transport.test.ts`: in-memory databases, ephemeral
  loopback servers and matching local test-client authentication headers.
- `packages/hub/test/fixtures/phase-lifecycle.mjs`: an isolated conformance database
  and ephemeral loopback server in the lifecycle child process.

The value is constructed in source as a synthetic fixture, not read from private
configuration or a real service. The change adds one existing-style Gitleaks rule
allowlist requiring both an exact anchored path from this two-file set and the exact
anchored fixture value. Default detectors and full Git-history scanning remain
unchanged. No ignore fingerprint, broad directory exception or history rewrite is used.

## Validation

Verified Gitleaks 8.30.1 was used with redacted JSON reports. The unmodified configuration
reproduced the three findings in a full-history scan. With the amendment, the full-history
scan exited 0 with no findings. Two positive controls confirmed the exact value is
allowed only at the intended paths. Five negative controls each exited 1 with one
`generic-api-key` finding: the same value at another path, a different synthetic value
at an allowed path, prefixed and suffixed paths, and a suffixed value.

Private reports and control fixtures are retained under
`~/.local/state/kommutator-maintenance/dec02-reliability/scan-fixture-review-am2b3pu8/`.
The original failing scan remains evidence; it was not called successful. This change
modifies scanner configuration and this report only. Node installation, builds and runtime
tests were not repeated for it; the separate pinned qualification worktree was untouched.
Independent security and external reviews approved the exact exception. Independent
QA repeated full-history scanning (203 commits, zero findings with the amendment)
and verified two allowed and eight rejected controls in a fresh private directory:
`~/.local/state/kommutator-maintenance/dec02-reliability/scan-independent-qa-sjc_8kfd/`.
This qualifies the scanner amendment, not the still-running runtime measurements.
