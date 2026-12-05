# N10 shared-source hub implementation

Source candidate on the approved N10 amendment (base design commit `9a92dce`). No release,
service activation, native grant admission or Desktop support qualification is implied.

The hub now provides strict `session.shared.upsert`, immutable public scope/kind and shared
prefixes, connection feature negotiation and shared-owner checks through the existing
authorization boundary. Ordinary callers still list/address shared handles and read messages
from shared senders. Live notifications for shared recipients are withheld when their host
connection has not negotiated support; durable unread deliveries recover through resync.
Registration keys retain their global namespace and original-snapshot replay behavior, with
cross-branch adoption rejected. Message receipts, sequences, membership and board CAS use
the existing handlers.

Schema 9 adds constrained scope/kind columns and immutable identity triggers; migrations
from 5/6/7/8 retain prior retired-operation/index upgrades. Historical registration JSON is
not rewritten. Public result schemas retain labels and validate shared handles. The shared
field definitions are reused by the experimental entrypoint. The active daemon's ordinary
whoami and upsert result parsing explicitly reject shared results; active local hello rejects
shared scope/kind assertions and still has no shared-source binding. Runtime contract 4,
daemon schema 6 and the daemon's advertised capabilities remain unchanged.

Changed areas:

- `packages/protocol/src/{schemas,results,hello,experimental-native}.ts`: strict method,
  registered projections and shared field reuse; no native grant handler.
- `packages/hub/src/{sessions,context,rpc,server,testing,phase-recorder,db}.ts` and
  `packages/hub/schema.sql`: admission, common owner gate, recipient eligibility and migration.
- `packages/hub/public/index.html`: fixed shared-source label from immutable fields.
- `packages/agentd/src/core.ts`: ordinary-only whoami result parser.
- Hub behavior tests and exact c794b72 legacy schema fixtures; DESIGN, PROTOCOL and
  ARCHITECTURE now distinguish implemented hub support from reserved local runtime work.

Validation uses Node 26.13.0 and pnpm 12.18.0 with an isolated frozen-lockfile installation.
The focused shared registration/migration/dashboard run passed 52 tests. Final ordered
`pnpm -r build` and `pnpm -r typecheck` passed. `pnpm -r test` passed protocol 53, hub 302
and agentd 359 tests, but CLI passed 405/408: three hook activity-cwd cases failed. Thus
the final full gate is **not green** (1,119 passed, 3 failed). Earlier integration attempts exposed
registered-union property typing and expected scope/capability assertion changes; these were
corrected. An added dashboard test initially responded before its scheduled fetch; advancing
the fixture timer fixed that setup error without weakening the assertion. An earlier full
workspace run passed 1,121 tests before adding that dashboard test.

The final failures were `keeps recorded owner context` for matching PostToolUse cwd,
activity-worktree PostToolUse cwd, and activity-worktree UserPromptSubmit cwd. The first two
failed in fixture SessionStart with `whoami` client `ipc-hello` timeout observations
(456.822 ms and 262.235 ms elapsed); the third failed `hook.poll` at `ipc-hello` after
90.516 ms. All three reported `ipc-timeout`. An unchanged focused control of
`test/claude-hook-activity-cwd.test.ts` passed all 16 tests. This does not establish a cause
or show that the failure is unrelated to this change. No timers/assertions were changed and
no further full retry was made. Full failed output, focused control, final build/typecheck,
and the earlier passing full run are preserved under
`~/.local/state/kommutator-maintenance/dec04-native-clients/n10-shared-hub/`.

New behavior coverage includes invalid field combinations, generic/cross-host adoption,
both cross-branch replay directions, lifecycle/replay/name allocation, shared owner gates,
actual legacy list parsing/addressing, receipt/replay/CAS/membership preservation, real
WebSocket capability removal and unread recovery, dashboard labels, schema8 legacy snapshot
replay, VACUUM INTO backup integrity and migration rollback. Supported older migrations are
also exercised. These are synthetic protocol/process tests, not native vendor evidence.

Remaining gates: independent source/security/QA review; release packaging; native catalog,
grant and IPC integration; real installed old-client/native Desktop acceptance; day-long
message delivery, physical subnet deny and unattended reboot. Optional cleanup tooling
`scripts/lib/test-data-cleanup.mjs` currently rejects schema9 (allowlist 6/7/8); review that
compatibility before release rather than assuming this increment enables operator cleanup.
No database backup, migration or queue mutation was performed against a running installation.
