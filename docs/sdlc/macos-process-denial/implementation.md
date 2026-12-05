---
feature: macos-process-denial
status: draft
---

# macOS process-denial diagnostic

## Scope and assumptions

This bounded experiment addresses the missing controlled access-denial evidence in
N02M of `../desktop-platform-clients/plan.md`. It does not change production primitives,
Node-API exports, timeouts, daemon behavior or installation policy. The existing ordinary
macOS addon suite remains unchanged and must still pass independently.

The diagnostic uses `/usr/bin/sandbox-exec` only for one owned native executable, with
`(version 1)(allow default)(deny process-info-pidinfo)`. No sandbox API is linked into the
addon, and no profile is installed globally. This is NOT a supported product dependency:
Apple DTS states that sandbox-exec is deprecated and SBPL is undocumented for third-party
use. Actual utility availability, profile recognition and denial behavior must be observed
on the selected macOS ARM64 runner. Missing or ineffective mechanisms fail the diagnostic;
there is no skip, mock denial or fallback accepted as qualification.

## Evidence sequence

1. Verify pinned Node 26.13.0, Darwin ARM64 and executable sandbox utility.
2. Start an owned long-lived child and establish its exact live birth through the addon.
3. Run an unsandboxed native baseline against that PID. Its direct `proc_pidinfo` succeeds;
   the shared `Process` implementation must return stable alive snapshots matching birth.
4. Run the same native executable under the isolated profile. It must observe direct
   `proc_pidinfo(PROC_PIDTBSDINFO)` returning zero with EPERM/EACCES, then the exact shared
   `Process::initialize` and two `snapshot` calls must produce unknown/null.
5. Verify the unsandboxed original witness remains alive with exactly the same birth and
   the owned target has not exited. Kill and reap only that owned target.

Each native invocation has an 8-KiB output limit and timeout capped at the smaller of
5 seconds or the remaining shared 12-second monotonic budget, with SIGKILL on expiry.
The runner checks the deadline after every synchronous invocation and before confirming
success, independently of delayed JavaScript timer callbacks. Deadline expiry fails even
if a process happens to return exit zero. The target also has a watchdog; cleanup has a
separate 2-second allowance. Timeout rounding can add up to 1 ms; OS scheduling and
termination latency can delay actual return further, so this is not a hard 12-second wall
execution guarantee. Such an overrun cannot qualify success. The CI step has a one-minute
outer limit. Portable real slow-child controls check aggregate expiry and per-command
failure without relying on a timer firing while spawnSync blocks.

The ordinary macOS addon suite runs before this separate diagnostic, so a profile/utility
failure cannot hide its results. Direct return values/errno and bounded stderr are retained
in the structured stage report; parser failure or unexpected success does not become a
pass. The executable includes the existing private OS header; no implementation copy or
stub replaces the process witness.

## Validation so far

On the Linux development host, the addon rebuilt and all 15 existing control tests passed.
The new standalone C++ executable compiled with warnings treated as errors; a controlled
live-target baseline passed and requested denial mode correctly failed because this is
not macOS. JavaScript syntax and diff checks passed. Two portable slow-child budget controls passed. These are control checks only.

No actual macOS sandbox diagnostic has run at this checkpoint. No N02M completion,
ordinary-user isolation, installed-client support or runtime compatibility is claimed.
Independent correctness/security/external review precedes hosted execution. If the runner
rejects the mechanism, retain the first failure and leave the qualification gate open.

## Research basis

- [Apple XNU proc_info.c](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/proc_info.c)
  routes PROC_PIDTBSDINFO through process security policy, including MAC and same-user checks.
- [Apple libproc wrapper](https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/libproc/libproc.c)
  returns zero on failed proc_info calls while leaving errno available.
- [Apple DTS on sandbox-exec and SBPL](https://developer.apple.com/forums/thread/661939)
  distinguishes deprecated custom sandbox facilities from supported App Sandbox.
- [Chromium process-info-pidinfo restriction](https://chromium.googlesource.com/chromium/src/sandbox/+/35355c1deaf48465dae9a9cf661a9aa2124024ab)
  supplies implementation evidence for the operation name, not an Apple API guarantee.

## Pre-hosted review corrections

Independent security review approved the original diagnostic scope. External review found
that a failed diagnostic would skip the subsequent ordinary macOS suite, and that blocking
synchronous commands could prevent the nominal watchdog from firing before success. The
suite now precedes the diagnostic. Shared monotonic checks and remaining-budget command
timeouts replace reliance on timer delivery; two actual slow-child negative controls pass
locally. No original addon tests were removed or changed. Hosted macOS execution remains
pending, and the 12-second budget is not presented as a hard OS wall-clock limit.
