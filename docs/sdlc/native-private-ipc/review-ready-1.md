---
type: review
target: "fcebe8f042e7c8f776466b1c02ac3025124d16ec"
iteration: 1
verdict: approve
findings: []
---

# N04 raw-server READY fixture review

Scope: the test-only diff from `5d5ec4b` to `fcebe8f`. This review compares
the new macOS and Windows raw-server fixtures with the N04 prelude design and
the native client's expected READY transition. It does not review all N04
source or claim platform qualification.

The fixture uses the ordinary native client and proves that a raw server
received a canonical client HELLO and confirmation before it withholds, delays
or corrupts READY. The client must reject and never publish a stream. On
Windows the standalone helper creates the endpoint through the production
`server_pipe` path, including the protected two-ACE DACL and remote-client
refusal; it does not mint N03 profile authority. On macOS the raw socket is
bound under a private profile directory and set to mode 0600 before connect.

An initial review found a false-positive path in the Windows invalid-READY
case: immediate pipe retirement after writing malformed READY could cause EOF,
which produces the same `peer-unverified` category as malformed READY. The
amended fixture keeps that pipe open beyond the original connect deadline.
The late-write branch now tolerates the expected closed client without treating
that as proof of delivery. A subsequent amendment raised only the test's
connect budget to 1000 ms and the held-server intervals beyond it; production
deadlines are unchanged. These changes address the verified fixture issues.

Node 26 syntax checks for both new JavaScript files and `git diff --check`
passed at this exact commit. The C++ helper and native behavior were reviewed
statically only. No local native dynamic, sanitizer or crash test was run.
Actual Windows and macOS target CI must compile and execute these fixtures.
The remaining second-principal, revocation, idle EOF and native-memory gates
in [QA round 2](qa-2.md) still block N04 readiness.
