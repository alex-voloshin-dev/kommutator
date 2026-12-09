# Native private IPC design — review round 1

Decision: changes. Internal and external findings were supplied by the parent orchestrator;
the architect did not run those reviewer agents. External evidence is retained in the
parent task's `native-ipc-design-external.log`. Both lenses identified the same three majors.

## Findings and revisions

1. **Major — never-served Windows anchor could capture a legitimate first client.**
   A pipe is connectable before ConnectNamedPipe, so a reserved unused first instance
   was not a safe name-only anchor. The revision makes the retained first instance
   servable, posts it before listen resolves, handles ERROR_PIPE_CONNECTED, and recycles
   it only after cancellation/completion drain. It holds a connection reservation for
   its lifetime; all additional instances reserve capacity before creation. Cleanup
   closes it last. Controls now include first-client races, repeated reuse, concurrent
   instances, last-client reconnect and exclusive collision without a name-ownership gap.
2. **Major — client could not know the server consumed confirmation.**
   Three prelude messages did not justify connect resolving after server verification.
   Added a fourth READY message containing both nonces, emitted after server verification
   and required by the client before connect resolves. Defined fragmentation, bounded
   read-ahead and preserving application bytes coalesced after confirmation/READY. READY
   concerns transport validation only; local write is never a message receipt or proof of
   peer consumption. Controls cover missing/invalid READY and post-confirm witness failure.
3. **Major — accepted peers had no independent authentication deadline.**
   The listen-creation timeout cannot bound future peers. Added required per-listener
   admissionTimeoutMs and an immutable monotonic deadline for each peer, starting at native
   acceptance before verification queueing. It includes prelude and ready-peer delivery.
   Idle accept waiter timeout/cancellation is separate; progress never renews the peer timer.
   Expiry cancels but retains all unreaped credits. Eight silent-peer capacity-recovery and
   trickle/queue-delay controls are mandatory; blocked kernels remain cleanup-pending.

## Revision status

Design and ADR revised, with this review record added. Header remains
`review_decision: revise` for independent round 2. Same-SID threat-boundary clarification
is preserved. No source implementation, build, runtime tests, target execution, push or
commit occurred. N03 qualification and actual N04 target gates remain open.
