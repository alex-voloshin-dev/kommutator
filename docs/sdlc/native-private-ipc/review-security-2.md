---
type: review
target: 15c1e57d4d1e4de7fe4b874951d0f0cd7808c247
iteration: 2
verdict: approve
findings: []
---

# N04 integrated security review, round 2

Scope: the integrated N04 change at `be273be` against `a45d7f4`, including the
native profile bridge, Windows named pipes, Darwin Unix sockets, peer witness,
prelude, reactor lifetime, Node-API boundary, and dormant TypeScript facade.
This was a source-only review. No native binary, sanitizer, crash diagnostic,
service, or deployment was run. Approval applies to this reviewed source, not
to production activation or unobserved target-platform behavior.

## Verified boundaries

- `ipc-windows.cc` constructs a local-only byte pipe with a protected two-ACE
  descriptor, verifies owner and exact ACL on server and client handles, and
  excludes instance-creation, DACL, owner, and generic-write rights from the
  client open mask. The first instance remains retained through recycling;
  pending IOCP operations are drained before its generation is reused.
- `ipc-darwin.cc` uses the native-held profile directory, checks no-follow
  socket type, owner and mode, and refuses ACL ambiguity. Its absent-ACL path
  requires volume capability, the no-follow returned-attribute observation,
  and stable device/inode. Cleanup unlinks only the created inode after held
  directory revalidation. No alternate path or permission fallback is added.
- `peer-process.cc` derives PID, process birth and principal from OS APIs;
  `ipc.cc` compares these with the profile and expected server, checks liveness
  again, and requires a bounded canonical prelude with reciprocal nonces before
  opening a connection. This is transport identity, not conversation authority.
- Native entrypoints independently validate argument count, types, bounds and
  tagged receivers. The profile/lease bridge retains native capabilities and
  checks live authority; it does not accept a JS pathname or expose a raw OS
  handle. Test controls are compiled only into the separately named test addon.
- Reactor commands, worker jobs, data and authentication credits are bounded.
  Cancellation and timeout checks precede worker dispatch and JS publication;
  kernel-reachable buffers remain owned until completion or asynchronous cleanup.
  Reviewed close transitions do not reopen a closed connection.

No confirmed blocker or major security finding remains in this scoped static
pass. The earlier nine integrated review findings are represented in the
current source; the Darwin stored-zero ACL fixture now separates refusal from
the fresh absent-ACL positive control without changing production policy.

## Qualification still required

Target Mac and Windows execution must independently demonstrate the SDK/API
assumptions, second-principal denial, PID/birth replacement behavior, malformed
prelude handling, and cancellation/late-completion behavior. Source review
cannot establish those runtime results. N04 remains dormant until the later
lifecycle and admission integration is reviewed.

## Darwin pending-connect addendum

The incremental review covers `f4fb9b3`, `73d164b`, and `15c1e57` on top of
the original reviewed source. `connect_endpoint` records both immediate
success and `EINPROGRESS` as pending, without admitting the peer. The reactor
registers write interest, checks `SO_ERROR` on readiness, and only then calls
`verify`, which obtains OS peer identity. A failed
completion closes that connection locally; the per-connection catch prevents
the exception from closing unrelated channels. `connection_step` checks the
original connect operation's cancellation and deadline before its pending
return, and terminal cleanup cancels/unwatches the channel. Event dispatch
ignores closed connections and uses a connection ID, so a late readiness
event cannot authenticate a retired or different connection.

This source path has no confirmed security blocker. The revised target fixture
requires a pending-to-writable-to-`SO_ERROR` transition even if the kernel
completed `connect()` immediately. It also checks a synthetic failed
descriptor. The kernel `EINPROGRESS` outcome is not itself forced; the
production completion path is shared by both syscall outcomes. Target execution
and cancellation/expiry controls remain qualification gates. No native dynamic
test was run in this review.
