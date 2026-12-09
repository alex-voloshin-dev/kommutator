# N03 dormant private profiles — implementation handoff

Implemented against the approved amendment in this feature directory. No production
agentd/CLI imports, runtime activation, installation, schema changes or service mutations.
Independent source review and QA are still required; design approval is not code approval.

## Source changes

- `native/platform-foundation/src/profiles.cc`: independent native descriptor parser,
  held/revalidated directory chains, platform owner/ACL/filesystem checks, private bounded
  record envelopes, nonblocking leases, native exclusive rename/CAS and explicit publication
  uncertainty. Existing N02 signatures are unchanged; N02/N03 share the aggregate lease
  counter and daemon-lock semantics. Profile descriptor revisions are pinned once observed.
- `src/profiles-core.ts`, `src/profiles.ts`, `tsconfig.json`: strict typed dormant facade,
  N01 schema validation, unforgeable facade construction, explicit existing/fresh outcomes,
  observation-only initialization reconciliation and separate `./profiles` export.
- `build.mjs`, `build-facade.mjs`, `package.json`: native sources plus separately compiled
  unshipped fault/barrier addon, explicit root-pinned compiler invocation and standalone gates.
- `test/profiles.test.mjs`, `test/profiles-child.mjs`: real private storage and child-process
  fixtures for CAS/ABA, bounds, native parser rejection, immutable descriptor binding,
  N02/N03 contention, concurrent initialization, crash/flush barriers, link/mode/path refusal,
  aggregate limits and real default-home chains. Additional target branches cover Windows
  locked files and macOS extended-ACL refusal.
- `test/profiles-target.test.mjs`: required-input second-account and nonlocal/shared-mount
  gates. Missing externally provisioned fixtures fail these target gates; no account/mount
  provisioning is performed by the tests.
- `.github/workflows/native-foundation.yml`: pinned temporary pnpm, frozen dependencies,
  reserved protocol/facade build and ordinary profile tests on the three native runners.
  This wiring has not yet been observed executing this source revision on hosted targets.
- `README.md`: API, build instructions, uncertainty semantics and qualification limits.

## Checks actually run

Using Node 26.13.0 and pnpm 12.18.0 in the dedicated worktree:

- Frozen dependency installation passed.
- Final ordered workspace gates passed: `pnpm -r build`, `pnpm -r typecheck`, then
  `pnpm -r test`: 87 files and 1,096 tests (53 protocol, 276 hub, 359 agentd, 408 CLI).
- Standalone native build passed with C++17, `-Wall -Wextra -Werror`; strict facade
  typecheck passed without skipLibCheck or suppression directives.
- Standalone control tests passed: 35 tests, no skips (15 preserved N02, 20 N03).
  This host is Linux/WSL on verified ext4; actual default-home and isolated temporary chains
  passed. Linux control does not qualify Windows or macOS.
- `git diff --check` passed. No configured lint/format command exists.

Early implementation checks failed on C++ misleading-indentation warnings and standalone
compiler resolution (`tsc` was not on the non-workspace package's PATH; an earlier direct
`typescript/bin/tsc` invocation also named the wrong alias entrypoint). Source formatting was
corrected and the build helper now resolves the repository's pinned compiler package and
invokes it through Node without a shell. Final native build/typecheck/control tests passed.
No full-workspace failure occurred and no blind full-suite retry was performed.

## Remaining gates and limitations

Windows/macOS source and platform fixtures are implemented but not compiled/executed by this
engineer. Hosted CI is wired for ordinary fixtures; its result must be retained separately.
The conservative ACL policy may reject real default macOS paths and the tests deliberately
expose that failure instead of accepting a prepared temp-directory result as qualification.
Actual second-account denial and accessible nonlocal/shared mounts were not supplied, so
`test:target` was not run. Native crash persistence, filesystem identity across reboot and
N17/N18 target acceptance remain open. No native platform support claim follows.

Legacy descriptor migration remains N06 work. No generic file delete, abandoned-temp cleanup,
multi-record transaction, source/grant admission, IPC, launch, host reservation, snapshot
preflight, first-WebSocket authorization, automatic retry or replay is introduced. Calls are
synchronous and must not be used in hook timing paths. Existing day-long, subnet, reboot,
vendor and runtime activation gates are unchanged. No packaging/release check was run because
this change is dormant source/fixtures, not a release or exported runtime candidate.
