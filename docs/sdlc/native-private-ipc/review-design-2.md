# Native private IPC design — review round 2

Decision: changes. The parent orchestrator reported internal approval with no findings and
external changes with three verified major findings. The external report is retained in
`native-ipc-design-external-round2.log` under permanent task state. These are supplied lens
results; the architect did not run those reviewer agents. Prior review records are retained.

## Findings and revisions

1. **Major — chunk success did not protect whole-frame integrity.**
   After a successful first chunk, refusal of a later chunk before dispatch could leave a
   partial frame on an otherwise reusable connection. Added native-enforced frame-wide
   writer ownership through the newline, one absolute deadline across all chunks, and
   taint/close on every failure after first chunk submission is attempted. Later-chunk
   queue refusal and cancellation between chunks cannot admit another frame. Controls
   explicitly verify no following bytes appear after these failures.
2. **Major — unsolicited closure had no terminal API notification.**
   Profile/lease invalidation could close an idle connection while success/data callbacks
   were suppressed and no pending operation notified the consumer. Added preallocated,
   exactly-once readonly closed promises on connections/listeners, delivered independently
   of data/readiness and operation callbacks. Framing subscribes before admission and
   disposes partial/queued frames and facade credits even while paused. Native OS-owned
   credits remain until actual reaping. Local closure and observed EOF are distinguished
   from an EOF still hidden behind unread buffered data.
3. **Major — TSFN event-loop reference policy was unspecified.**
   Always referenced could prevent normal exit from reaching cleanup; always unreferenced
   could exit before pending promises settle. Defined centralized keep-alive owners and
   JS-thread-only ref transitions: idle/import-only unreferenced, ref before dispatch,
   live resources and pending delivery/cleanup keep alive, final drain unrefs before
   environment cleanup. Unreaped blocked kernel work remains an explicit limitation.
   Fresh-process controls cover import, failed connect, final close, live idle resources
   and pending promise/terminal settlement without forced-exit false greens.

## Revision status

The design and ADR are revised and this record added for independent round three.
Header remains `review_decision: revise`; the architect has not approved the revision.
No source implementation, build, runtime tests or target execution occurred. N03
qualification remains a prerequisite; N04 target and vendor gates remain open.
