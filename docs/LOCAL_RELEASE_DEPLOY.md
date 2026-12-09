# Optional local release deployment

The hub and shared client daemon are different processes. Updating a plugin does not replace
an already running agentd. The optional timer applies qualified published versions to both
services on a trusted Linux x64 host. It uses the existing default Docker deployment, private
key, database and `~/.kommutator` state. It does not change vendor installations or profiles.

This is disabled by default. The operator must explicitly authorize local service restarts;
a feedback message or release alone cannot grant that permission. Prereleases marked in
GitHub are included when their tag is numeric `vMAJOR.MINOR.PATCH`. Semver suffix tags are
not supported. Node 26.13.0, pnpm 12.18.0, gh authentication, git, flock, Docker Compose and access
to the local Docker socket are required. Docker access is a powerful host permission.

Create `~/.config/kommutator-release-deploy` with mode 0700 and `policy.json` with mode 0600:

```json
{
  "enabled": true,
  "repository": "alex-voloshin-dev/kommutator",
  "authorization": "deploy-released-hub-and-agentd",
  "baselineVersion": "0.0.0"
}
```

The baseline is the operator-verified version already applied to both services. Use `0.0.0`
to perform an initial managed deployment of the current qualified release. After success,
the durable checkpoint takes precedence. Policy must remain outside the private updater state
at `~/.local/state/kommutator-release-deploy`. Never put credentials in this policy.

Render `scripts/local-release-deploy.service.in` to
`~/.config/systemd/user/kommutator-release-deploy.service`, substituting absolute `@REPO@`
and `@NODE@` paths without whitespace. Copy `scripts/local-release-deploy.timer.in` to
`~/.config/systemd/user/kommutator-release-deploy.timer`. Then:

```sh
systemctl --user daemon-reload
systemctl --user enable --now kommutator-release-deploy.timer
node scripts/local-release-deploy.mjs status
```

## Historical transition from the pnpm 10.18.0 updater

This records the earlier pnpm 10 migration. For current deployment, follow the Node 26
cutover instructions below; do not install this historical toolchain.

Before publishing the first release that requires pnpm 10.34.9, refresh any installed
updater from a reviewed, trusted checkout containing the new source-validation gate.
The old updater requires `packageManager: pnpm@10.18.0`; installing a newer pnpm binary
alone does not update that gate and the new release would leave its attempt blocked.

1. Stop the timer with `systemctl --user stop kommutator-release-deploy.timer` to prevent
   another scheduled attempt. Inspect `systemctl --user status kommutator-release-deploy.service`
   and allow an active oneshot to finish before changing its checkout or toolchain. Do not
   kill it just to upgrade the updater. Confirm that the private state's `update.lock` is
   free, including any manually started updater, and prevent concurrent manual runs during
   this maintenance window. Stopping the timer alone does not drain an active service.
2. Inspect the updater's status, retained attempt logs and actual running service versions.
   Preserve the checkpoint and backups. If an earlier attempt is `working` or `blocked`,
   investigate and reconcile it using the procedure below; do not erase state to bypass
   the block or accept an unverified deployment.
3. Point the service's `WorkingDirectory` and `ExecStart` at the reviewed updater checkout
   and explicit Node 24 executable, then run `systemctl --user daemon-reload`. Install or
   provide pnpm 10.34.9 through the service's existing PATH. Check `pnpm --version` and
   executable resolution using the service's configured user, PATH and working directory;
   an interactive shell's pnpm version is not sufficient. Keep the service's existing
   permissions and access restrictions.
4. Preserve the old checkout and retained release clones while any running daemon uses
   their code or dependencies. Verify the new updater's status and source gate, then
   restart the timer with `systemctl --user start kommutator-release-deploy.timer` only
   after the checkpoint is reconciled and the toolchain checks pass. Publishing and
   authorizing the subsequent service deployment remain separate operator actions.

The timer checks every five minutes while the user's systemd manager and WSL are running.
It waits for uploaded Linux assets and successful latest exact-commit Release checks and
Secret scan runs. It builds a fresh release clone and Docker image, verifies existing and
rendered deployment settings, backs up both SQLite databases, recreates the hub, and restarts
agentd from that retained clone. Actual running versions fence accidental downgrade even if
the baseline was set too low. It does not rebuild the working contributor checkout. The
CLI still uses the existing user configuration/key; a missing Claude registration requires
the real vendor SessionStart hook, normally by resuming that conversation.

The oneshot service intentionally uses `KillMode=process`: agentd is a persistent detached
child that must survive the updater's exit. Stopping this updater does not stop agentd. A
failed or interrupted update is blocked, not retried or rolled back automatically. Inspect
its private attempt logs, database snapshots and actual service versions before reconciling:

```sh
systemctl --user stop kommutator-release-deploy.timer
node scripts/local-release-deploy.mjs reconcile retry 'Inspected services and retained attempt; safe to repeat the upgrade.'
# Or accept only after independently verifying both services match the target version:
node scripts/local-release-deploy.mjs reconcile accept 'Verified both services and backups; target version is deployed.'
systemctl --user start kommutator-release-deploy.timer
```

Keep retained clones while their daemon is running; the daemon's code and dependencies live
there. Do not restore a backup or downgrade a schema automatically. Port publication remains
127.0.0.1:8787; existing Windows LAN ingress is unaffected. Actual Windows reboot, physical
subnet and day-long usage remain separate acceptance gates.


Tracked source modes are normalized to Git's regular/executable modes inside the private
attempt directory before Docker COPY. The built image must pass actual non-root startup and
healthcheck with a synthetic key and isolated tmpfs database before any production downtime.
This catches runtime permission failures that a root build-stage import cannot detect.


## Deployment readiness and retained blocked work

Deployment readiness requires exact runtime contract 4 and the selected version, with explicit
hub connectivity. Aggregate `degraded` is accepted only for unchanged blocked rows present in
the complete pre-activation snapshot (same ID, method and error), with no other health issue.
The result records the remaining blocked count and warning; aggregate status stays degraded.
New/changed blocked work, malformed evidence and other degradation still block the attempt.
This never removes or resends work and does not certify every client registration.

Publishing a client/hub release does not replace the separately installed updater runner.
Before using this gate, stop its timer, drain the oneshot and check its lock as above. Stage
the reviewed updater script with its `scripts/lib/` dependencies and asset verifier in a new
private runner directory, point the systemd unit at it with the existing private Node26/PATH,
and daemon-reload. Preserve the old runner and active daemon checkout. Inspect checkpoint
and actual versions before a pinned cutover; restore the timer only after verification or
explicit inspected reconciliation. Do not modify or lower aggregate runtime health to make
an old updater pass.

## Runtime contract 4 and local state schema 5 transition

This transition changes Claude process identity and retirement paths. Service deployment
and client reconnection are separate: a healthy contract-4 daemon does not prove that an
already loaded MCP or lifecycle hook has upgraded. Existing authorization to deploy released
hub and agentd versions remains applicable; this procedure grants no additional authority to
change vendor settings or terminate client processes.

For the first transition:

1. Stop the updater timer, let any active oneshot finish, verify the updater lock is free,
   and prevent concurrent manual updater runs. Preserve the checkpoint, retained runtime
   and backups; inspect and reconcile any blocked attempt before proceeding.
2. Complete release qualification and publish the matching runtime assets and qualified
   plugin catalogs before resuming affected clients. Verify the selected release and commit;
   do not use a partly published catalog or an unrelated newer artifact for the transition.
3. Deploy the qualified services under the existing service-restart authorization, retaining
   the ordinary database backups and health checks. Verify the exact expected daemon runtime
   contract, **4**, alongside actual service versions and hub connectivity. A merely positive
   contract number is insufficient. This is a required cutover verification; do not assume an
   installed updater's generic health check already enforces exact-contract equality.
4. Before reconnecting each affected Claude owner, update its installed MCP and **all**
   lifecycle-hook wiring to the compatible runtime, exit that owner's old process, and start
   a new process with trusted hooks. `/reload-plugins` or healthy global status alone does
   not establish this activation. Verify that new owner's registration and SessionEnd;
   verify preserved identity/topic memberships only when its unique predecessor is positively
   proven dead. Do not copy subscriptions from ambiguous or unrelated owners.
5. Report service deployment and client readiness separately. Resume the updater timer after
   service qualification or explicit failure reconciliation. Individual unrelated old clients
   may remain alive but unavailable until their own wiring update and restart; no host-wide
   client shutdown is required. Record that readiness limit instead of claiming every loaded
   MCP reconnected.

The safety boundary is enforced per owner: old Claude hello bindings reject, same-live-PID
legacy adoption rejects, and unverified legacy owners cannot receive native delivery. An old
hook can still write its legacy-path end marker before IPC rejection; that marker belongs
to its old PID/birth and cannot retire a different fresh process's journal. Consequently,
mixed old/new lifecycle hooks **within a reconnecting owner** and hot downgrade remain
unsupported. Complete that owner's wiring upgrade before its new registration; do not
attempt to repair it by accepting an old marker in a new namespace.

Older daemons cannot read schema 5. Never roll back the database or runtime automatically
after migration; retain recovery material and use the existing blocked-attempt inspection
and reconciliation procedure. Short client checks do not close day-long, reboot or platform
acceptance gates.

## Node 26 runtime cutover

The Node 26.13.0 / pnpm 12.18.0 migration uses:

```sh
node scripts/local-release-deploy.mjs cutover --expected-version 0.12.0 --expected-commit <qualified-40-hex-commit>
```

Both constraints are mandatory; ordinary `run` keeps its existing release-selection behavior.
The exact published candidate, resolved commit, latest CI, downloaded asset checksums,
source catalogs and runtime metadata must match before backup or activation. A newer
unrelated release cannot replace the selected candidate. Preparation failures retain a
blocked attempt; reconcile only after inspecting services and retained recovery material.

After qualification and before publication, stop the timer, drain an active oneshot and
verify the updater lock is free. Retain the checkpoint and old runtime. Stage the trusted
new updater with its `scripts/lib/` dependencies and `scripts/verify-plugin-export.mjs`.
Use the verified private Node 26.13.0 executable (including its LICENSE and libatomic
prerequisite); install exact pnpm 12.18.0 in a private prefix. Node 26 does not bundle
Corepack. Asset verification requires Python 3.12 or newer (tarfile data filter), and runs
during preparation before downtime. The qualified npm bootstrap is `npm install --global --prefix <private-prefix>
--ignore-scripts pnpm@12.18.0`; platform optional dependencies supply the native executable.
Verify Node's absolute path/version and pnpm's effective 12.18.0 version in the service
PATH and candidate cwd: pnpm follows a project's packageManager pin. Update the service's
absolute Node entrypoint and PATH, then daemon-reload while the timer remains stopped.
Invoke cutover only with the qualified version and commit; keep polling quiescent through
activation and actual hub/daemon runtime verification. Restore the timer only after success
or explicit failure reconciliation. This runbook does not grant deployment authorization.

### Hub schema 8 bounded-resync transition

The hub migrates schemas 5, 6 and 7 atomically to 8, including both
`deliveries_unread_session_seq` and `message_targets_message_id` indexes. Index builds
read retained history and require disk space; their startup duration is not bounded
by a resync page. Qualify fresh startup and migration before activation, preserve the
ordinary VACUUM INTO backups, then verify user_version=8, both indexes and quick_check.
Verify backup integrity and its original schema separately. Failed index creation
rolls back the migration; preserve the blocked checkpoint and investigate. Older hub
binaries reject schema 8: fix forward, never restore old history after new operations.
Deploy the hub before daemons; old daemons retain legacy burst behavior until upgraded.

### Hub schema 9 shared-source transition

The hub migrates supported schemas 5–8 to 9 in one transaction. Existing sessions
retain `identity_scope=session` and a null `source_kind`; the migration adds
constraints for the dormant shared-source identity. It does not rewrite message,
membership, sequence or board history. Before activation, preserve the usual
`VACUUM INTO` backup and verify its `quick_check` and original `user_version`.
After activation, verify the current hub database has `user_version=9`, passes
`quick_check`, retains `deliveries_unread_session_seq` and
`message_targets_message_id`, and has the new `sessions_shared_insert` and
`sessions_scope_update` triggers. Check the backup separately. Keep the old hub
runtime and backup as evidence, but do not start old hub code against schema 9 or
restore the older database after new operations; investigate and fix forward.

This migration does not activate a Desktop client or establish chat-level
identity. A passing database check does not qualify native Windows/macOS or
Desktop delivery.

## Local state schema 6 disposition transition

Schema 6 adds retained local disposition audit records without changing hub schema
8 or runtime contract 4. Back up both databases with `VACUUM INTO` as usual. The
migration supports schemas 0–5, is transactional and preserves existing rows.
Older daemons reject schema 6; do not downgrade the runtime or restore a prior
backup after new work has been admitted. Prefer fix forward.

Disposed rows remain in the database but leave the active queue and health counts.
The existing updater's active outbox gate is unchanged; daemon status additionally
reports a disposition count and warning. A release, restart or updater run never
disposes work. Any production disposition requires separate explicit approval of
the exact row after inspection; see `OPERATIONS.md`.
