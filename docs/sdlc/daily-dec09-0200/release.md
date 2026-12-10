---
type: release
feature: daily-dec09-0200
status: released
version: 0.20.0
changelog:
  - "Add opt-in bounded hub phase diagnostics and dormant native client foundations."
  - "Add a constrained hub-side shared Desktop source record, without activating a Desktop client."
  - "Allow explicit disposition of coherent historical malformed-address outbox records."
  - "Clarify offline topic routing and exact-row blocked-outbox guidance."
  - "Update ws and cross-spawn to patched dependency versions."
breaking: []
---

# Kommutator 0.20.0 release

Prepared on 2026-12-09 from the private December 2 candidate plus merged
`origin/main` through the independently reviewed feedback guidance PR #80
(`020c2471beef9e57e1750216ed1fa3c898d88e94`). Published on 2026-12-10
after explicit user authorization. Tag `v0.20.0` points to
`108b3bfe1aeb60582bc98c416019d7b480e94e5d`; PR #58 merged as
`464d872b5d28c365df1790b9cf6df4f2564e51af`. The previous private
December 2 archives and checksums were produced from a different source head
and were not published.

## Added

- Bounded, disabled-by-default hub phase diagnostics for dispatch, transaction
  and reply submission. This can help investigate a specific stall; it does
  not prove delivery, commit or the cause of historical availability failures.
- Dormant native Windows/macOS foundations: experimental schemas, process and
  profile primitives, and target test infrastructure. These do **not** enable
  Windows/macOS Claude or Codex clients, an installer, signed bootstrap,
  native idle wake or supported Desktop integration.
- Hub-side constrained shared Desktop source storage and routing groundwork.
  No local grant path or real Desktop chat acceptance is qualified; the
  production daemon does not activate this source type.

## Fixed and security

- Operator-controlled disposition accepts otherwise coherent retained sends
  containing historical malformed address syntax. New sends retain strict
  validation. The original rows, replay identity and audit remain preserved;
  no automatic resend or disposal is performed.
- `ws` is updated to 8.23.1 and `cross-spawn` to 7.1.2.
- Bounded hook and IPC diagnostics preserve more failure evidence without
  changing the 90 ms IPC timeout, 140 ms hook entrypoint timer or temporary
  300 ms full-process test limit.
- Operator and MCP guidance explains that direct handles require a non-gone
  recipient, while a subscribed topic can retain messages for the original
  absent hub session. Senders must also be topic members; moving from direct
  to topic delivery can widen the audience. The daemon health issue and
  deployment readiness check remain unchanged, and no blocked work is
  automatically disposed or resent.

## Compatibility and limits

The hub database moves from schema 8 to 9 while the daemon state remains
schema 6 and the active runtime contract remains 4. Back up and verify before
cutover; do not roll back a migrated database to old code. The existing Linux
CLI/hub path remains the supported production route.

Issues #9, #19, #22 and #25 remain open. The storage observer's synthetic
low-load cells captured their injected stalls, but overload cells lost useful
intervals; two measured pairs had p99 increases above 13% and enabled CPU
totals were roughly 5.6–7.4% higher. Production workload coverage and root
cause are not established. See the [storage qualification](../storage-phase-diagnostics/qa.md).

Day-long delivery, physical subnet deny, unattended Windows reboot/logon,
other-platform release bundle execution, real Desktop conversations and native
idle wake remain unvalidated. A passing exported synthetic E2E must not be
reported as any of those gates.

## Completed release gates

- Exact-head branch/PR and tag Release checks, Secret scans and isolated
  native-foundation matrix checks passed on the tagged source. Tag runs:
  Release checks `48540619230`, Secret scan `48540619269`, native foundation
  `48540619369`. The local source, history and artifact scans are recorded below.
- Immutable assets were published before PR #58 merged its catalog references.
  Anonymous downloads matched their SHA-256 values. Real clean Claude and Codex
  CLI installations launched MCP 0.20.0, returned private setup HTTP 200 and
  rejected a foreign Origin with HTTP 403. These are synthetic clients, not
  real vendor conversations.
- Maintenance was announced before the local cutover. The updater timer was
  stopped, its service inactive and its lock free. Pinned cutover completed
  without manual reconciliation; hub, shared daemon and live Codex MCP are
  0.20.0, runtime contract 4, hub connected, caller active and active outbox
  empty. Current daemon schema 6/hub schema 9 and pre-cutover daemon schema 6/
  hub schema 8 backups passed `quick_check`; required hub indexes and triggers
  were verified. Checkpoint is idle/appliedVersion 0.20.0 and timer active.
  The observed result was announced in `kommutator-feedback` as message
  `811965c4-73cb-489a-899d-828dcaea822f`.

The December 2 [candidate](../daily-dec02-0200/release.md) documents the
earlier passed gates and false-positive artifact scan, but none of its private
archive hashes or exact-head qualification applies to this refreshed source.

## Local qualification and private assets

The final feedback guidance PR #80 passed branch and PR release checks and
secret scans on `b671198811c312fce81b549a3278b7a357a44bb4`; independent
correctness, security, external review and QA approved it. The optional
hosted Codex Review could not start because the account's code-review usage
limit was exhausted; this is not a reviewer approval.

After merging PR #80 into this candidate, frozen installation, ordered build,
typecheck and workspace tests passed: 53 protocol, 304 hub, 359 agentd and
417 CLI tests, **1,133 total**. `pnpm release:check` passed before and after
catalog regeneration: 1,133 workspace tests, 166 script tests, integrity,
clean-PATH bootstrap and synthetic exported-plugin E2E. The checks do not
qualify live vendor dialogues or native clients.

Exact-head PR #58 checks on `b92caac10fd0ebf51cc874b52a2185872959ab54`
passed: both Linux release checks, both secret scans, and native-foundation
Windows, Ubuntu and macOS experiment jobs. The first macOS job in run
`48338269825` ended `cancelled` after 15 minutes with no runner name, steps or
job log. Its failed-job rerun (attempt 2) completed successfully in 46 seconds.
The first cancellation is retained as runner-allocation evidence, not reported
as a passed source test or explained by the successful rerun. These native
jobs qualify isolated experimental primitives only, not product clients.

Fresh private assets were generated from the refreshed candidate. Both
adjacent `.sha256` sidecars match the archive bytes:

| Asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `kommutator-v0.20.0-linux-x64.tar.gz` | 100027358 | `4841c79ba9cc847aa4c968b1300454aa5c66454bdb18ec5409ef242548acf6c9` |
| `kommutator-v0.20.0-claude-linux-x64.zip` | 49769847 | `fd8c8dd75dc54c22bceaeb72fdc8393a1ff970e29014b3dc7b404eacee40f97b` |

The published assets were anonymously downloaded and verified against these
private originals under `~/.local/state/kommutator-release-prep/dec09-0200/`.
The December 2 assets and hashes were not substituted.

Gitleaks 8.30.1 scanned 74 commits since v0.19.2 and the committed source
snapshot: both exited 0 with no findings. The raw exported-artifact scan
exited 1 with two findings, both in the Codex/Claude `runtime/release.json`
entries for `path-key@3.1.1-path-key-license`. Each value was independently
matched to the SHA-256 of the corresponding included license bytes. The raw
scan is **not** described as clean; no scanner exception was added. The
final evidence-only commit passed branch, PR and tag CI secret scans.
