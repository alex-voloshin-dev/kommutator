---
type: release
feature: daily-dec02-0200
status: draft
review_decision: proceed
version: 0.20.0
changelog:
  - "Add disabled-by-default bounded hub dispatch, transaction and reply-submission observations."
  - "Allow explicit safe disposition of otherwise coherent historical malformed-address send records without weakening new admission."
  - "Update ws to 8.23.1 and cross-spawn to 7.1.2."
breaking: []
---
# Kommutator 0.20.0 private daily release candidate

**Superseded on 2026-12-09.** The branch has since merged newer `main` source.
The private assets and exact-head checks recorded below belong only to the
December 2 commit and must not be published for the current branch head. See
[the refreshed candidate](../daily-dec09-0200/release.md).

Prepared from merged source `9711c9460fe6af8f6888cfeaaa34d6e9a381a837` on
`release/daily-dec02-0200`. The AF release summary selected a minor increment from
0.19.2 to 0.20.0; no breaking changes were identified. This is a private candidate; publication and activation await the remaining gates and
the authorized end-of-day window. Working runtime remains 0.19.2. No tag, release
publication, deployment, production capture, queue disposition or message resend has
been performed by this preparation. Any publication remains subject to the end-of-day decision and maximum-one-release-per-day
rule; no future publisher is configured.

## Added

Optional hub-local phase evidence observes dispatch/decode/invoke/encode,
transaction/BEGIN/body/COMMIT/ROLLBACK and local reply submission without introducing
an await in domain transactions or changing replay, receipts, membership, sequence,
board-CAS or connection-fence contracts. Capture remains disabled by default and needs
explicit startup configuration plus a new private output file. Fixed memory, byte,
duration, nesting and pending-write limits apply; records exclude application data,
SQL, arbitrary errors and credentials. Missing observations do not establish non-commit,
delivery or health. See [implementation](../storage-phase-diagnostics/implementation.md).

## Fixed

Explicit local disposition preview/apply accepts otherwise coherent retained send records
under their historical message schema, while new admission retains strict address
validation. Owner/replay/CAS/audit and in-flight/waiter fences remain enforced. The retained
row and uncertain historical outcome are preserved; no automatic resend or deletion is
introduced. The accepted CLI reason remains `work-reconciled`. See
[historical-address QA](../malformed-outbox-disposition/qa.md).

## Security

Dependency updates include ws 8.23.1 and cross-spawn 7.1.2. Their source changes are
already in the merged baseline; this candidate changes version metadata and generated
release catalogs rather than introducing another dependency update.

## Source qualification and retained limitations

Merged test/evidence work preserves bounded hook failure phase/reason observations before
fixture cleanup and clarifies wake versus receipt semantics. The 90 ms IPC, 140 ms
entrypoint and 300 ms full-process test limits remain unchanged. The diagnostics exposed
an actual qualification failure without assigning its historical cause; see
[hook QA](../hook-feedback-diagnostics/qa.md). Issues #9, #19, #22 and #25 remain open.

The unchanged storage runtime completed the reviewed twenty-cell source qualification:
four 300-second 1/2-RPC/s cells passed useful coverage with zero losses and all ten
injected stalls captured per cell; six 5/10/50-RPC/s cells passed safety only, with
substantial interval loss explicitly retained. Five interleaved enabled/control pairs
passed the declared limits: median achieved-throughput loss 0.00014184% (<=5%) and
median p95 increase 1.81306% (<=10%). This measures the specified offered load, not capacity.

P99 remains a material limitation: pairs 3 and 4 increased 13.3853% and 13.2712%; other
pairs varied in both directions. Enabled CPU totals were 5.647%–7.411% higher, with
final RSS deltas -0.203 to +1.207 MiB. These costs are not erased by the accepted p95
and throughput thresholds. No p99 or CPU threshold was invented after execution.
The original inconclusive 10-RPC/s cell and the separately reviewed terminal-ACK
fixture repair remain distinct evidence. See [independent storage QA](../storage-phase-diagnostics/qa.md).
The version-only candidate does not rerun the unchanged hundred-minute qualification.

Unknown production peak rate, burstiness and method mix still prohibit claiming that
synthetic coverage qualifies a particular live workload. There is no production capture,
worker/storage-owner migration, kernel/durability tuning or root-cause finding.

## Candidate validation

Preparation gates and artifact hashes are recorded below as they complete. Independent internal/external metadata review and QA approved the private candidate;
final committed-head CI and public installation/rollout remain required. The initial candidate commands use pinned
Node 26.13.0 and pnpm 12.18.0 with normal umask 022 and separately precreated private logs.

- Version synchronization: passed.
- Frozen installation: passed.
- Ordered build: passed.
- Ordered typecheck: passed.
- Ordered workspace tests: passed, 1,084 (41 protocol, 276 hub, 359 agentd, 408 CLI).
- Fresh export/package and generated catalog hashes: passed; actual archive hashes match sidecars.
- Full release check after catalog regeneration: passed (1,084 workspace tests, 163 script tests, dependency audit/integrity, version/catalog checks, clean-PATH bootstrap and synthetic exported-plugin E2E).
- Redacted gitleaks 8.30.1 history scan: exit 0. Source snapshot first absolute-path scan: exit 1, 25 findings; each mapped to an existing exact-path/value fixture exception. A controlled relative-path scan from the snapshot root applied the unchanged configuration and returned exit 0. Both results are preserved.
- Exported artifact scan: raw exit 1, two findings. Both are path-key license SHA-256 values in runtime manifests, independently matched to the actual license payload bytes; no scanner exceptions changed. This is a reviewed false-positive result, not a raw clean scan.
- Independent metadata review and QA: pending.

Private permanent preparation root:
`~/.local/state/kommutator-release-prep/dec02-0200/`.
First-attempt logs and exit records are retained there. No failure is automatically retried.
Catalogs will refer to private, unpublished 0.20.0 assets and must not be merged or used
for installation before those exact assets are published after the remaining gates and within the authorized end-of-day window.

## Private artifacts

Fresh export: `~/.local/state/kommutator-release-prep/dec02-0200/export/`.
Fresh assets: `~/.local/state/kommutator-release-prep/dec02-0200/assets/`.

| Asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `kommutator-v0.20.0-linux-x64.tar.gz` | 100025880 | `7560325af6da0e8c65fe7fc028a90e92729acd41079706c91641d9e2a8f69cf3` |
| `kommutator-v0.20.0-claude-linux-x64.zip` | 49766994 | `9f94ed539e826ca8da16c26414cb8b58dc32c3010826fa3f559c29a1ff1265a5` |

Both assets have adjacent `.sha256` files. They are private and unpublished; generated
catalog references must not become active before these exact bytes are published.

## Not validated

Public download/hash verification and real clean Claude/Codex installation of a published
0.20.0 asset have not run because nothing is published. No live vendor dialogue, native
idle wake, day-long delivery, independent physical-subnet deny, Windows reboot/logon,
other-platform bundle execution or production capture is claimed. The passing synthetic
exported-plugin E2E is not a substitute for these cases.
