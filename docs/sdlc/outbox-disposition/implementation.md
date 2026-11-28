---
type: implementation
feature: outbox-disposition
status: ready-for-review
date: 2026-11-28
---

# Implementation handoff

Implemented the approved DESIGN §19 and `tech-design.md` contract in the isolated
`design/outbox-disposition` worktree. Agentic Forge 2026.11.21 software-engineer,
engineering-standards and JavaScript/TypeScript packs were read; stack-detect and
artifact-home completed. Repository build-first requirements override generic
stack fallback commands. Dependencies are isolated and installed from frozen pnpm
lock under Node 26.13.0 / pnpm 12.18.0.

## Changes

- Strict local-only request/result schemas in protocol/dispositions.ts; unchanged
  strict session operation-status responses and runtime contract 4.
- Schema 6 immutable audit and explicit schema-5 migration; transaction rollback
  and immediate database close on failed migration. Active and retained accessors
  are separate; active lifecycle scans, flush and health exclude disposed work.
- Exact revision of row, observation, owner and audit with a per-start random nonce;
  synchronous transactional apply, restart-safe exact request replay, immutable
  historical observation snapshot, fixed count/byte caps, bounded metadata only.
- Operator authority is CLI hello only. Historical observation association uses
  its recorded local key/method/outbox ID rather than current lifecycle equality;
  session observations still enforce their existing exact owner fences.
- Exact in-flight/waiter exclusions and late success/rejection guards preserve
  retained rows. Registry update/remove/fail also guard disposed records.
- CLI inspect/dispose validate before IPC, use lazyStart=false, never resend,
  never delete work and expose no MCP/hub operation.
- OPERATIONS, PROTOCOL and LOCAL_RELEASE_DEPLOY document commands, permissions,
  uncertainty, compatibility and migration. No live row was inspected or disposed
  by this work; no service/release action was performed.

## Checks actually run

- Baseline main `764289b` built CLI: `outbox inspect --id 1` exits 1 with Unknown
  command outbox; isolated KOM_HOME remains empty.
- Baseline schema-5 Registry from separate main dist rejects a candidate schema-6
  database with `unsupported agentd state schema` (isolated file).
- Ordered build and typecheck passed, then final focused agentd disposition and
  migration tests: **26/26**; built CLI argument/no-daemon test: **1/1**.
- Core tests include real conformance hub, actual Unix IPC hello/inspect/apply/replay,
  retired-owner fencing, observation/audit preservation, real database close/reopen,
  revision invalidation, caps, malformed input, migration rollback, unrelated inflight
  progress and controlled obsolete success/rejection callback guards.
- Session wire results pass the unchanged strict OperationBlocked schema; no
  disposition field/outcome is introduced.

Private logs: `/tmp/kom-disposition-build4.log`,
`/tmp/kom-disposition-typecheck5.log`, `/tmp/kom-disposition-focused3.log`,
`/tmp/kom-disposition-cli3.log`, `/tmp/kom-disposition-old-reader.log`.

## Failed/intermediate checks and remaining gates

The first test typecheck failed on an optional test sessionId; corrected without
production behavior changes. First focused run: 21 passed / 1 existing migration
assertion expected schema5; updated it to schema6. An initial CLI filter used
`@kommutator/cli` and matched no project; the corrected `kommutator` run passed.
These invalid/failing runs are not counted as qualification.

Independent review/QA, integrated ordered full workspace tests, scripts, packaging,
CI, clean installs and deployment remain parent-owned release gates. Built CLI
happy-path preview/apply/replay against the real socket is a QA follow-up: the
engineer suite currently tests the socket path directly and the built CLI's
validation/no-daemon path separately. Existing updater compatibility relies on its
unchanged active-queue health shape; integration qualification must verify it.
No historical availability/registration/IPC incident is claimed fixed here.
