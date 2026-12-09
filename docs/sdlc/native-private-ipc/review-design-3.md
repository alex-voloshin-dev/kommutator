# Native private IPC design — review round 3

Decision: changes. The parent orchestrator reported internal approval and external changes
with one verified major finding. External evidence is retained in
`native-ipc-design-external-round3.log` under permanent task state. The architect did not
run those review agents. Prior records remain preserved.

## Finding and revision

**Major — terminal-before-data cleanup could discard a complete final response.** A native
read may succeed and EOF may arrive before the JS completion queue drains; Darwin EV_EOF
can also coexist with unread socket data. The prior unconditional terminal-priority rule
would clear a response already available to settle a pending request.

The revision separates hard close from orderly EOF. Hard close and authority invalidation
still suppress stale data immediately. Orderly EOF freezes writes/new admission but preserves
receive order and preceding successful reads, draining buffered bytes within existing
resource ceilings. Only valid responses matching calls registered before EOF on the same
connection/generation may settle; queued/new requests and notifications do not dispatch.
The framing adapter acknowledges processing before the final closed promise settles.
Incomplete UTF-8/frame tails fail explicitly after any prior complete eligible response.

The EOF drain has a fixed 100-ms ceiling and does not extend individual caller deadlines.
A permanently paused consumer cannot retain capacity forever. Invalidation overrides the
drain; OS-owned credits remain until reaped. Controls now delay JS draining until response
and EOF are queued, cover buffered Darwin EV_EOF, fragmented/coalesced replies, truncation,
no new post-EOF admission, revocation and stalled-consumer recovery.

## Revision status

Design and ADR revised for independent round four; this is not architect approval.
The header remains `review_decision: revise`. No source implementation, build, runtime tests,
target execution or push occurred. N03 qualification and N04 native/vendor gates remain
separate prerequisites. The parent authorized continuation within the six-round design budget.
