# Feedback release review

Scope covers #84, #85 and #86. Independent correctness and security review
approved membership and owner checks, cursor order, the read denial and
wake suppression on replay. QA checked 100 focused hub cases and strengthened
the comparison of foreign and unknown read faults. Final review approved the
updated tests and CLI NUL caveat. External lens: failed (read-only runtime,
external transfer of the diff denied). No external approval is claimed.

The first run passed build and typecheck. CLI passed 416 of 418. We updated
the live tool inventory from 17 to 18 and asserted board_keys by name.
SessionEnd with stalled diagnostics took 308.198 ms against 300 ms (#9).
In the next run that case took 182.528 ms. Two SessionStart fixtures in
claude-hook-activity-cwd timed out during ipc.hello. The first recorded a
93.5 ms registry commit and the second recorded two commits totalling
81.6 ms within a 90 ms request budget. The underlying delays are unexplained.
The follow-up isolates temporary fixture storage on tmpfs. All timing limits
and production storage settings are unchanged. Hosted CI uses ordinary storage.

The tmpfs diagnostic exposed a fixture that cleared TMPDIR while the preload
required the parent and child temporary roots to agree. Forwarding tmpdir()
keeps the guard intact. Another stale-socket lifecycle case missed registration
with no recorded hook observation (547.55 ms). A traced four-file run on disk
passed both of those cases but missed two other SessionStart registrations.
These observations remain unresolved under #9 and #19. The dependency audit
required Vite 7.3.8 and the lockfile also updates Hono to 4.13.26.

Final independent dependency and fixture review approved the patch. Frozen
install, ordered build, typecheck and all 1,135 workspace tests passed with
TMPDIR=/run/user/1000. The audit reported no known vulnerabilities. The two
export scan matches are SHA-256 digests independently matched to the bytes of
the path-key license in each runtime. Development review decision: proceed.
