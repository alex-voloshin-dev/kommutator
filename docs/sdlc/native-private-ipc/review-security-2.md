---
type: review
target: be273bef6b35066e959cd01b0c1c97c6affb2bf6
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
