---
type: review
target: "55cd03a"
iteration: 1
verdict: approve
findings: []
---

# N04 idle terminal fixture review

Scope: test-only diff from `39cc538` to `55cd03a`. The existing native
transport source and its production deadlines are unchanged. This static
review checks the fixture against the N04 idle revocation and EOF design;
it does not establish target runtime behavior or complete the full gate.

The profile-close case begins with a published open pair and no pending
read. It closes the retained profile and requires `profile-closed` terminal
reasons for both connections and the listener, refused new admission and
read/write calls, no old readable/EOF callbacks, and final native reaping.

The EOF case also starts with no pending read or buffered application bytes.
It requires a real EOF callback, observes `eof-draining` in that callback,
checks admission and writing are refused, starts the first read there,
requires a null read followed by `closed = eof`, and checks no callbacks
arrive after terminal settlement. The normal-exit child and its final-close
marker prevent a forced process exit from being counted as success.
`readable` can legitimately fire while EOF is being drained: the Windows
backend may mark an EOF event readable, and the common reactor dispatches
both notifications. The fixture therefore checks callback stability after
terminal settlement rather than requiring zero pre-terminal readable calls.

Node 26 syntax checks for both changed JavaScript files and
`git diff --check` passed. No local native dynamic, crash or sanitizer test
was run. Hosted Windows and macOS target CI must execute the fixture.
Backpressured consumers, facade queue-credit release, and exact native
credit timing before and after reaping remain separate N04 gates; this
test does not prove them.
