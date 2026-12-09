---
type: "review"
target: "cb58a844613c102ebd950f227d857d82b692fa67"
iteration: 1
verdict: "changes"
findings: [{"severity": "major", "location": "native/platform-foundation/src/ipc.cc:1052", "issue": "Peer can become null after current check; queued recheck dereferences it.", "suggestion": "Retain and validate peer before enqueue; revalidate dispatch."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:297", "issue": "Control jobs start after cancellation or expiry because only runtime stopping is checked.", "suggestion": "Carry immutable deadline and cancellation/owner checks into worker dispatch."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:370", "issue": "Client/server admission credits end when completion is queued, before JS publication.", "suggestion": "Retain admission quota/deadline through publication or actual cleanup."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:807", "issue": "Queued completion can resolve success after operation cancellation/deadline.", "suggestion": "Recheck original deadline and cancellation immediately before publication; preserve unknown effects."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:855", "issue": "Readiness callback ignores profile/lease invalidation until reactor closes state.", "suggestion": "Validate authority immediately before callback."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:1249", "issue": "Reservation count is released before registry slot removal; insertion can silently fail and still submit work.", "suggestion": "Reserve actual slot or retain reservation until removal; explicitly unwind insertion failure."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:1209", "issue": "JS reads read-ahead vector while reactor retirement can swap it.", "suggestion": "Use reactor-owned atomic readiness notification."}, {"severity": "major", "location": "native/platform-foundation/src/ipc-darwin.cc:66", "issue": "Darwin ACL success means entry found; current check accepts populated ACL and rejects empty result.", "suggestion": "Validate ACL and empty-entry result with captured errno; provide target empty/nonempty controls."}, {"severity": "major", "location": "native/platform-foundation/src/ipc.cc:647", "issue": "Unchecked open/draining stores can overwrite concurrent hard closure; reason CAS prevents subsequent close repair.", "suggestion": "Make live transitions conditional CAS and closure irreversible; cover all open/auth/EOF paths."}]
---

# N04 integrated review round 1

Frozen base: a45d7f4. Independent correctness lens, completed security lens (ipc-integrated-security1.md), and external CLI. Root verified the listed source locations. No target execution is inferred.

## 1. native/platform-foundation/src/ipc.cc:1052
Peer can become null after current check; queued recheck dereferences it.
Retain and validate peer before enqueue; revalidate dispatch.

## 2. native/platform-foundation/src/ipc.cc:297
Control jobs start after cancellation or expiry because only runtime stopping is checked.
Carry immutable deadline and cancellation/owner checks into worker dispatch.

## 3. native/platform-foundation/src/ipc.cc:370
Client/server admission credits end when completion is queued, before JS publication.
Retain admission quota/deadline through publication or actual cleanup.

## 4. native/platform-foundation/src/ipc.cc:807
Queued completion can resolve success after operation cancellation/deadline.
Recheck original deadline and cancellation immediately before publication; preserve unknown effects.

## 5. native/platform-foundation/src/ipc.cc:855
Readiness callback ignores profile/lease invalidation until reactor closes state.
Validate authority immediately before callback.

## 6. native/platform-foundation/src/ipc.cc:1249
Reservation count is released before registry slot removal; insertion can silently fail and still submit work.
Reserve actual slot or retain reservation until removal; explicitly unwind insertion failure.

## 7. native/platform-foundation/src/ipc.cc:1209
JS reads read-ahead vector while reactor retirement can swap it.
Use reactor-owned atomic readiness notification.

## 8. native/platform-foundation/src/ipc-darwin.cc:66
Darwin ACL success means entry found; current check accepts populated ACL and rejects empty result.
Validate ACL and empty-entry result with captured errno; provide target empty/nonempty controls.

## 9. native/platform-foundation/src/ipc.cc:647
Unchecked open/draining stores can overwrite concurrent hard closure; reason CAS prevents subsequent close repair.
Make live transitions conditional CAS and closure irreversible; cover all open/auth/EOF paths.

## Dispositions and limits
External global frame-cap EOF suggestion is not accepted as a major: approved bounded contract permits resource-pressure EOF timeout/unknown. Add the qualification control without inventing success guarantees.
Unresolved closed-promise hypothesis not confirmed: terminal processing and completion publication are ordered on the same JS thread.
Darwin API reference: https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man3/acl_get_entry.3.html . Target execution still required separately.
Scoped Windows prepare/retire guard appears corrected by source; deterministic concurrency control remains required.
Parent N04 requires common controls and authored target fixtures. Actual target execution is independently gated by N17/N18. Full saturation, cancellation, late-completion and negative prelude fixture coverage remains incomplete.
Concurrent PR58 alters versions/catalog/Linux launcher, no private IPC consumer. Main checkout and services untouched.
