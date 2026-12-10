# Independent QA: 0.20.0 release candidate

Date: 2026-12-02. Verdict: **approve the private release candidate**, conditional on
final committed-head CI and the publication/installation/rollout gates below.
This is not publication approval outside the authorized end-of-day window.

## Scope and provenance

QA inspected the candidate diff against merged baseline
`9711c9460fe6af8f6888cfeaaa34d6e9a381a837`, the release engineer's actual command
logs and exit records, generated metadata and the actual private archive bytes.
QA added no tests, ran no parallel build or full suite, and changed no runtime source.
The gates below were executed by the release engineer; QA independently verified their
recorded results. Earlier storage qualification was executed by this QA agent and is
reported separately in [storage QA](../storage-phase-diagnostics/qa.md).

The eleven tracked candidate changes are version constants/manifests and generated
archive URLs/hashes. All root/workspace and plugin versions are 0.20.0; Node 26.13.0
and pnpm 12.18.0 remain pinned. No dependency, schema, runtime contract, hook deadline,
production capture configuration or domain behavior changes were added by packaging.

`git diff --name-only 55249cf2a525bf26f00ba951657220a4c57d29bb HEAD -- packages/hub/src spikes/storage-phase*`
returned no files. The release candidate adds no further changes to those paths.
Consequently the reviewed twenty-cell storage qualification remains applicable to the
unchanged runtime and harness; its original source revisions, protocol labels, failed
first attempt and performance limitations remain attached. The generated release-version
constant is intentionally different. No hundred-minute benchmark was rerun or claimed.

## Verified gates

Private evidence root: `~/.local/state/kommutator-release-prep/dec02-0200/`.
Each command has a retained `logs/<name>.json` exit record and corresponding log.

| Gate | Observed result |
| --- | --- |
| Frozen pnpm installation | exit 0 |
| Ordered build, typecheck, workspace test | all exit 0; 1,084 tests: 41 protocol, 276 hub, 359 agentd, 408 CLI |
| Fresh export and packaging | both exit 0 |
| Full post-catalog `pnpm release:check` | exit 0; 1,084 workspace and 163 script tests; audit, integrity, clean-PATH startup and synthetic exported E2E pass |
| History scan, `v0.19.2..HEAD` | exit 0 |
| Source snapshot, original absolute target | exit 1; 25 findings retained |
| Source snapshot, controlled relative target | exit 0; empty findings array |
| Exported artifact scan | raw exit 1; two reviewed nonsecret license-digest findings |

The 17 manually executed phase-analyzer/terminal helper tests belong to the earlier
source qualification. They are not included in the 163 script-test count and are not
represented as a new candidate run or automatic CI coverage.

QA independently mapped all 25 absolute-target findings to existing exact-path AND
fixture-value exceptions using the actual snapshot source lines and unchanged scanner
configuration. Absolute paths prevented those anchored exceptions from matching. Scanning
`.` from the snapshot root corrected invocation, not policy; the raw failed attempt is
preserved. Both artifact findings are the path-key license SHA-256
`48da2f39e100d4085767e94966b43f4fa95ff6a0698fba57ed460914e35f94a0`.
QA independently hashed both actual `runtime/payload/THIRD-PARTY-LICENSES/` files.
The raw artifact scan is not described as clean. An initial QA read-only verification
used the wrong license base directory and raised FileNotFoundError; after locating the
actual payload path, both byte checks passed. This was a verification-command error,
not a product or scanner failure.

## Artifact consistency

QA independently read and hashed both actual assets, compared their sizes and adjacent
sidecars, and checked generated catalog/launcher references. They match:

| Asset | Bytes | SHA-256 |
| --- | ---: | --- |
| Linux x64 tar.gz | 100025880 | `7560325af6da0e8c65fe7fc028a90e92729acd41079706c91641d9e2a8f69cf3` |
| Claude Linux x64 ZIP | 49766994 | `9f94ed539e826ca8da16c26414cb8b58dc32c3010826fa3f559c29a1ff1265a5` |

Independent metadata review separately checked archived version/runtime manifests.
These are private, unpublished assets; generated catalogs must not become active before
these exact bytes are published. No new implementation defect was found in this scoped
release-evidence check.

## Remaining gates and limits

- Commit the reviewed metadata/docs and require the final exact-head CI and secret scan.
- Respect at most one release per America/New_York day and the end-of-day window.
- Publish immutable matching assets before merging catalogs; verify anonymous public
  downloads, checksums and actual clean Claude/Codex installations/MCP startup/private
  setup/foreign-Origin rejection from the published assets.
- Perform the documented pinned local rollout and version, connection, database, backup,
  checkpoint and timer checks. Nothing in this QA task changed production services.
- Storage capture remains disabled by default. Low-load synthetic coverage does not
  qualify an unknown production workload. Six overload cells establish safety only;
  retained loss, p99 regressions and increased CPU remain material limitations.
- No production queue disposition/resend, root-cause resolution of historical issues,
  real model dialogue, native idle wake, day-long delivery, physical-subnet deny,
  unattended Windows reboot or other-platform acceptance is established.

No tests or assertions were weakened. Earlier failures remain in their source QA records;
this candidate's successful packaging gate does not explain them.
