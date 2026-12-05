# N01 independent QA

Scope: experimental native-client contract reservation only. Active runtime contract 4,
daemon schema 6 and hub schema 8 remain unchanged. This review does not qualify native
handlers, operating-system security or desktop chat isolation.

## Test hardening

Added four behavior tests to `packages/protocol/test/experimental-native.test.ts`:

- A complete conversation hello retains its authority fields, while mixed shared-source
  fields, another protocol and malformed process identifiers are rejected.
- Challenge counters and process IDs enforce their bounds without coercion. Proof and
  nonce encodings reject trailing whitespace, control characters and noncanonical hex;
  UUID checks reject noncanonical encodings. Canonical JSON preserves an opaque birth
  containing quotes, backslashes and Unicode.
- Shared public identities require explicit scope, kind, project, wake and capability;
  conversation defaults cannot silently supply these shared-source facts. Grant material
  and mixed labels are rejected.
- The platform/environment matrix keeps Windows and WSL distinct. Catalog/public project
  identifiers reject empty, padded, multiline and oversized values.

Existing tests additionally cover the exact ordered challenge representation, sensitivity
to each bound field, old-hello rejection of the new shared branch, legacy host retention
versus fresh random-suffix validation, and operation-owner separation. The challenge
serializer prepares authentication input; these tests do not establish HMAC authentication.

## Executed checks

Using pinned Node 26.13.0 / pnpm 12.18.0 and the worktree's existing dependencies:

- `pnpm --filter @kommutator/protocol typecheck`: passed.
- `pnpm --filter @kommutator/protocol test`: 53 tests passed in six files.
- Both staged and unstaged `git diff --check`: passed.

Private logs: `contracts-qa-typecheck.log` and `contracts-qa-test.log` under
`~/.local/state/kommutator-maintenance/dec04-native-clients/`.
No production source, services or configuration were changed by QA. No build or broad
workspace/release gate was rerun concurrently with other work.

## Unresolved evidence and later gates

The engineer's earlier integrated run remains **1083 passed / eight CLI failures**.
The failures occurred in SessionStart IPC hello fixtures. Focused candidate and baseline
passes of 16/16 do not explain those failures or make that integrated run green. See
`implementation.md` for the original evidence and bounds of the baseline comparison.

No additional schema defect was observed by these checks after the independent review's
persisted-host correction. Runtime grant verification, constant-time HMAC comparison,
nonce expiry and single use, authenticated peer/process birth, catalog revocation,
reconnect/migration state machines, replay behavior, native Windows/macOS execution and
real desktop shared-source integration remain implementation and acceptance gates.
Full hosted qualification and packaging remain parent-owned; focused protocol success
does not replace them.

## Full hosted qualification follow-up

On source head `be32acb4f3b0531df3a87087c152c28e1324855f`, branch
[47461606860](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47461606860)
and PR [47461636833](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47461636833)
completed the full release-check workflow successfully. Corresponding secret scans
47461606847 and 47461636777 passed. The develop review decision returned `proceed`
with approved review round 2 and green hosted qualification plus independent QA.
These results qualify the dormant N01 contract changes, not native platform/runtime
integration. They do not establish the cause of the earlier eight local IPC failures.
