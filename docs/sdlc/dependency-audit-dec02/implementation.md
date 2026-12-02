# December 2 dependency audit repair

## Scope and assumptions

Issue #48 is a narrow dependency hygiene change. Package versions remain 0.19.2;
this work does not release, deploy, restart services, change public contracts or
claim to fix historical availability incidents. The existing workspace behavior
suites provide compatibility coverage; no tests are added just to assert versions.

The isolated worktree started at `50067e259920514dd267cb9b588e792c76428e46`.
Implementation used Node 26.13.0 and pnpm 12.18.0 from a private toolchain PATH.
The existing dependency-update discipline in
[the Hono update](../hono-security-update/change-summary.md) applies: target only
vulnerable packages, retain the SDK version, and require a fresh frozen install
and a full audit without ignored advisories or overrides.

## Advisory and graph evidence

On 2026-12-02, the baseline frozen install passed. `pnpm audit --json` reported
one critical and one high advisory:

| Package | Advisory | Baseline path | Patched floor |
| --- | --- | --- | --- |
| cross-spawn 7.0.6 | [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m): Windows batch-file command injection | CLI → MCP SDK 1.32.2 → cross-spawn | 7.1.0 |
| ws 8.22.2 | [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr): unbounded automatic Pong buffering | Direct dependency of hub, agentd and CLI | 8.23.0 |

The hub and agentd actually use `ws` for their network transport. Existing frame
size limits do not establish protection against automatic Pong buffering. The SDK
imports cross-spawn in its stdio **client** transport; this repository's MCP shim
uses the stdio **server** transport. Native Windows clients remain unsupported.
Those source observations do not establish present exploitability of the Windows
advisory, nor justify retaining an affected transitive dependency. No production
exploit or stress test was run.

## Changes

- Raise the three direct `ws` manifest ranges from `^8.22.2` to `^8.23.0`.
- Refresh the lockfile to compatible `ws` 8.23.1 and `cross-spawn` 7.1.2, including
  integrity hashes and snapshot references. These are the versions selected by
  the targeted pnpm resolver, verified against registry metadata. Their Node
  engines (`>=10.0.0` and `>= 8`) accept the pinned project runtime.
- Keep MCP SDK 1.32.2 and its existing cross-spawn `^7.0.5` range. No direct
  cross-spawn dependency, override, audit exemption or unrelated upgrade is added.

The first attempted transitive update supplied an explicit version to pnpm;
pnpm rejected it with `ERR_PNPM_UPDATE_VERSION_ON_INDIRECT_DEP`. The corrected
`pnpm -r update cross-spawn --lockfile-only` resolved within the SDK's existing
range. This tooling failure and all check logs are retained privately under
`/tmp/kommutator-dependency-audit-dec02/`.

## Validation

Candidate `pnpm install --frozen-lockfile` passed. Full `pnpm audit --json` reports
zero info, low, moderate, high and critical advisories. `pnpm -r why ws cross-spawn`
confirms one installed version of each package, at the candidate versions above.
Private baseline/candidate audit JSON, dependency graphs, registry metadata and
install logs are retained with the check logs.

Ordered `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all passed:
993 tests (41 protocol, 222 hub, 329 agentd, 401 CLI). No gate failure was observed;
`git diff --check` also passed.
Independent review/QA and packaging qualification are separate parent-workflow gates. The
installed production services remain unchanged; this source repair is not a
claim that deployed binaries contain the patched graph. Day-long delivery,
physical subnet and reboot acceptance gates remain open.
