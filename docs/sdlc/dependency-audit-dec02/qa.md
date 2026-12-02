# December 2 dependency audit QA

## Result

PASS on 2026-12-02 in the isolated dependency-audit worktree, using Node
26.13.0 and pnpm 12.18.0 through the private toolchain PATH. QA began packaging
execution only after the implementation engineer released ownership of dist.
No implementation or test files were changed by QA.

`pnpm release:check` exited 0. Its sequential checks passed:

- Frozen install and full dependency audit; version and hosted-plugin checks.
- Workspace build, typecheck and tests: 993 tests in 81 files, zero failures.
- Release/helper/runtime script tests: 163 passed, zero failures, skips or cancellations.
- Fresh Linux x64 export, checksum inventory, runtime content identities and notices.
- Both vendor exports initialized with a clean PATH and completed private setup and
  cache-removal smoke checks.
- Exported synthetic end-to-end flows passed: identity isolation, resumed Claude
  ownership, offline queued send, cross-vendor send/read/reply/topic/board, shared
  daemon survival and restart.

The complete gate log is retained privately at
`/tmp/kommutator-dependency-audit-dec02/qa-release-check.log`. This QA run had no
failed checks or retries. The earlier rejected transitive-update command remains
recorded in implementation.md and its original private log.

After packaging, QA independently ran `pnpm -r why ws cross-spawn` and
`pnpm audit --json`. The installed graph contains exactly one ws version (8.23.1)
and one cross-spawn version (7.1.2); MCP SDK remains 1.32.2. Audit reported zero
advisories at every severity. Logs are `qa-graph.log` and `qa-audit.json` in the
same private directory. The lockfile contains only these runtime versions and
retains the updated manifest ranges; no vulnerable older runtime entry remains.
`git diff --check` passed.

## Coverage assessment

Tests added: none. This change updates dependency resolution without changing
application behavior. Version-mirroring tests would duplicate the manifests and
lockfile rather than protect behavior.

Existing hub transport integration exercises authenticated WebSocket upgrades,
hello/host binding, authorized delivery and large valid messages. Agentd transport,
recovery and shutdown tests exercise real sockets, synchronization failures,
reconnects and a lost mutation reply without replay. CLI process tests cover MCP
and hook entrypoints and their timing constraints.

The export script bundles runtime imports from source against the installed graph;
packaging smoke and end-to-end checks therefore exercise fresh bundled transport
code as well as workspace builds. Export verification checks checksums, identities
and license notices; it is not a separate vulnerability scanner or an assertion
that every installed dependency is retained by the bundler. The SDK's cross-spawn
client-transport path is not the application's stdio-server path.

## Defects and remaining limits

No defects surfaced. No production exploit or stress test was run, and native
Windows batch-file behavior was not exercised. The audit establishes the current
registry advisory result for the resolved graph, not universal absence of defects.

Qualification is Linux x64 with synthetic clients. Actual vendor acceptance,
other platforms, day-long operation, physical subnet filtering and reboot gates
remain open. No release, deployment, restart, hook installation or production
change occurred; already deployed binaries are not qualified by this source check.
