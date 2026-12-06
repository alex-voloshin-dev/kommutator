# ADR 003 — fixed native child launch and independent lifetime

Status: accepted design; implementation and target qualification pending.

## Context

A shared daemon must survive one wrapper's exit without escaping host policy. Generic detached spawn cannot by itself establish Windows job independence, trusted executable closure, fixed handles or exact creation evidence. Kernel timeouts do not establish cancellation.

## Decision

Native fixed absolute Node/daemon launch, clean bounded environment, null stdio and no inherited authority handles. Windows creates suspended, requires actual no-job membership before resume and fails closed when breakaway is denied/unknown. macOS uses qualified spawn extensions for session/cwd/fd/signal control. Retain exact process witnesses and uncertain attempts without automatic respawn. A bounded independent child registry uses exact-PID waitpid WNOHANG scans, not blocking waits or waitpid(-1). Public attempt close preserves reaping responsibility. Standalone main-environment cleanup wakes/stops the registry without waiting for or signalling healthy daemons; embedded Node, Worker launch and addon hot unload are unsupported. Explicit live image/attempt/backing/handle/metadata quotas remain charged after worker completion. N06 child startup fences remain mandatory before state access; OS creation alone is not readiness or authorization.

Windows cancellation distinguishes resume-never-submitted from resume-submitted. Before resume submission, late creation, cancellation or failed checks terminate only the retained suspended child and keep independent cleanup ownership until observed exit, even after attempt close. An unresolved resume remains observation-only because execution may have begun. A definitive completed failure under exclusive primary-thread ownership, or a remaining positive suspend count, retains suspended-child cleanup until observed exit; a successful resume or unexpected zero count does not authorize termination. Termination failure or delay is uncertain cleanup, never proof of noncreation. The native transition serializes cancellation with resume submission and never automatically retries either launch or application work.

## Alternatives considered

1. Node child_process detached spawn: less native code and appropriate for existing Linux path, but lacks the selected Windows suspended-membership verification and precise lifetime policy. Keep Linux unchanged; do not infer native qualification.
2. Always inherit host job: simplest policy compliance, but parent/host job teardown can terminate a daemon used by unrelated wrappers. Fail with actionable policy status instead of promising survival.
3. Retry through WMI/service/task or ignore denied breakaway: might produce a detached child, but bypasses host policy and adds service/consent dependencies. Rejected.
4. POSIX fork/setsid/custom child setup: flexible and supports older SDKs, but unsafe work after multithreaded Node fork expands complexity. Require qualified posix_spawn extensions; separately review fallback only if a real target lacks them.
5. Blocking waitpid on a background worker: moves blocking off JS but can still prevent teardown for the entire healthy daemon lifetime. Rejected; use nonblocking exact-PID scans and stop/wake, with ECHILD as unknown.
6. Execute retained fd on all targets: attractive race guarantee, but not what selected CreateProcessW/posix_spawn APIs provide. Retain/revalidate private paths and disclose same-principal limitation instead.

## Consequences

Some managed host cells remain unsupported. Exact SDK/API and parent-exit fixtures are release gates. Successful create/resume does not authorize state access. Normal healthy child lifetime must not retain parent event-loop or cleanup ownership. The standalone main-environment boundary and native parent-exit controls are qualification gates. Blocked kernel work may retain resources after logical deadline, and uncertainty must be reconciled rather than retried.

The supported macOS standalone route assumes exclusive reaping ownership for native-spawned children. Reject observable auto-reaping signal policy and qualify coexistence with pinned Node child_process behavior; competing reapers are unsupported. ECHILD or a separate birth check cannot make arbitrary competing-reaper/PID-reuse races safe.
