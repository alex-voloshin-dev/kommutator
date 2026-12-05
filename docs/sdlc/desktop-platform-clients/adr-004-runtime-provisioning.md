# ADR 004: Immutable provisioning and explicit shared-runtime activation

Status: proposed; prior technical review complete. Implementation was authorized on
December 4; native qualification remains pending.

## Context

Current plugin bootstrap already copies verified content-addressed runtime payloads outside
vendor caches. Several apps can install different versions while sharing one daemon.
Copying payloads is not an authority to interrupt another app, downgrade its schema or
discard pending work. A plugin cache can disappear independently of the shared runtime.

## Decision

Extend the existing immutable payload mechanism with a selected-runtime CAS record and
durable activation journal. Extension installation stages a verified candidate. For an
existing profile, only an explicit local management action activates an exact candidate.
First setup uses a local coordinator to initialize and verify its own absent-source
activation epoch. Ordinary restart from an already verified selection needs no new
coordinator or backup and must refuse unexpected schema migration.

Separate provisioning/activation leases from daemon lifetime ownership. Respect the
defined lock order and verify positive old-owner exit. The updater never opens the database;
the target acquires lifetime and exclusive endpoint ownership before its checked VACUUM
INTO backup and migration. Both remain held continuously until database close. Legacy
migration first persistently disables all old launch producers and verifies exit of old
writers and in-flight contenders; the new lease/endpoint cannot fence their old cleanup
algorithm. This quiescence persists across crash/reboot, including a crash before the new
schema would reject old readers. Unknown or uncontrollable producers block migration.
The external coordinator commits
the verified journal epoch after checking target evidence; the target never reacquires
activation ownership while holding lifetime ownership. Admission stays closed until that
exact verified epoch, including if the coordinator crashes. Retain blocked/outstanding
operations. Interrupted activation is
blocked for evidence-based reconciliation, never automatic rollback or blind retry.
Old clients cannot choose a second endpoint or downgrade the selected runtime.

## Alternatives considered

- **Run directly from each plugin cache:** fewer copies, but cache removal and independent
  app updates affect shared runtime ownership. Existing immutable design already avoids it.
- **Newest plugin automatically restarts the daemon:** simpler update UX but interrupts
  unrelated sessions and can cross a compatibility/schema boundary. Rejected.
- **Mandatory separate daemon installer:** clear ownership but makes normal onboarding
  more complicated; retain only as an explicit policy-required route.
- **Automatic rollback to the previous directory/database:** can lose new admitted work
  or use an incompatible reader. Rejected; fix-forward or proven compatible recovery only.

## Consequences

The UI distinguishes staged and active versions. One app's uninstall leaves shared state
and other apps usable. Runtime garbage collection is deferred. Native signing and release
integrity, interrupted updates and stale-wrapper races must be qualified. See
[activation design](tech-design.md#7-provisioning-activation-and-recovery).
