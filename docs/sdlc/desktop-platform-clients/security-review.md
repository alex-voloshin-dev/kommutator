---
type: review
status: complete
target: docs/sdlc/desktop-platform-clients/tech-design.md
iteration: 3
verdict: approve
review_decision: proceed
findings: []
date: 2026-12-02
---

# Native desktop design security review

An independent security reviewer examined the design and ADRs against the source and
the stated OS-account threat boundary. Final verdict: approve, with no remaining
blocking findings in the reviewed design.

Resolved findings and amendments:

- Only the target owning lifetime lease and endpoint may back up and migrate;
  admission waits for exact-epoch coordinator verification.
- A legacy contender can pause before socket unlink and ignores new leases.
  Supported migration requires persistent producer quiescence and positive contender
  exit across crashes/reboots, and blocks when that cannot be maintained. This is not
  protection against deliberately running an uncontrolled legacy binary.
- Distribution verification pins the reviewed Kommutator publisher/manifest trust root;
  an unrelated valid signature is insufficient.
- Independent environments require distinct stable hub host IDs. Collision preflight
  is not atomic reservation; the explicit replacement reason suspends reconnect.
  A later correctness clarification retains reasonless replacement as an unresolved
  bounded-reconnect design/qualification gate, not a solved collision detector.
- Windows job inheritance must not silently make another application's daemon die
  with the launching app. Only policy-permitted independent launch can qualify.

The reviewer also verified protected SID ACLs, remote-pipe rejection, native-owned
macOS sockets, reparse/private-file requirements, post-dispatch uncertainty and
fail-closed chat authority. Same-account hostile processes remain outside the guarantee.

This is document review, not native execution or certification. Signing, OS privacy,
independent app lifetime and migration failure cases remain release qualification gates.
No code, installed plugin, service or production data changed during this review.
