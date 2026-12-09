# P17 hub source inventory — 2026-12-06

This inventory checks the existing N10 hub source against the hub portion of the
native-client P17 checkpoint. Source base: `origin/main` at
`86c8d8c7275c81dc5ccc5b454b3855bdee8311a2`; the shared-source admission
implementation entered through `c9e11557475fb20b512e5b9437abc9c2898fa576`.
The P17 plan was not present at this base, so this is an N10 source/QA checkpoint,
not a claim of complete P17 implementation or acceptance.

## Source findings

- `packages/hub/src/sessions.ts` advertises `shared-desktop-source-v1` in `hello`
  and accepts it only when the peer offers it with protocol 1. The dedicated
  `session.shared.upsert` path and common owner check reject missing negotiation.
  The active daemon does not offer the feature or admit a local shared owner.
- `packages/hub/src/db.ts` uses schema 9, migrates supported schemas 5–8 and
  constrains immutable shared scope/kind. The shared branch requires vendor
  `other`, a `shared-` name/handle, explicit project, wake off and capability
  none. Generic register/update/reincarnate and cross-branch replay cannot adopt
  a shared row. Ordinary sessions retain their existing scope and wire meaning.
- The exact `c794b72` legacy `results.ts`, `schemas.ts` and `hello.ts` fixtures
  match their source bytes (`git show | cmp`). The hub test parses a new
  `session.list` response with that legacy result parser, retains the shared
  handle and vendor `other`, sends to that handle from an ordinary session, and
  reads a message from the shared sender. The old client can address the handle;
  the parser does not understand shared privacy semantics.
- The WebSocket transport test removes and renegotiates the feature and verifies
  that an unread shared delivery is withheld then recovered. The dashboard test
  renders “Shared Claude Desktop source — all chats” from scope/kind, regardless
  of editable role/status, without labeling an ordinary `shared-` name as a
  shared source. These are local candidate tests, not an H01 live-hub observation.
- Schema migration tests cover 5/6/7/8, original registration replay, rollback
  and a pre-upgrade `VACUUM INTO` backup. No production database was opened.

## Ordered source gate

Node 26.13.0 and pnpm 12.18.0; isolated frozen-lockfile installation succeeded.
At the unchanged base head, `pnpm -r build` and `pnpm -r typecheck` passed.
The first `pnpm -r test` run passed protocol 53/53, hub 304/304 and agentd
359/359, then failed CLI 415/416 in
`claude-hook-activity-cwd.test.ts > keeps conflicting SessionStart cwd rejected`.
The fixture observed `whoami` `ipc-hello` timeout after 150.478 ms; its two
local registry COMMIT spans were about 54.16 and 87.49 ms, while hub
`session.upsert` took about 0.636 ms. This is a baseline failure at `origin/main`,
with no established link to P17 or any historical availability issue. No broad
retry, native fault/sanitizer/saturation diagnostic or `release:check` was run.
The original logs are retained in
`~/.local/state/kommutator-maintenance/dec06-p17-hub/` as
`kommutator-p17-hub-{build,typecheck,test-first}.log`.

No hub code change was indicated by this inventory. The H01 live candidate,
native grant/IPC admission, actual old installed clients and Windows Claude
Desktop acceptance remain separate gates. This work did not deploy, migrate,
merge, release or change production services.
