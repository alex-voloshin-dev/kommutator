# November 28 feedback triage

## Release candidates

- Reports 538/539/541: named updates silently resolve to a suffixed name. Existing
  allocation and replay stability are intentional; expose the confirmed requested
  and resolved names without changing identity allocation or claiming current occupancy.
- Report 541: hook wake policy was confused with native idle wake, and a cursor
  copied from a predecessor hid new-owner inbox headers. Clarify capabilities and
  identity-scoped cursors in MCP descriptions and shipped skill guidance.
- Reports 530/538/541: missing Claude authority and missing daemon registration
  are distinct. Preserve static authority failure reasons and reproduce a deadline
  before publication. No invented authority or larger deadlines.

## Separate recovery contract

Reports 529/531/532/537 request disposition of nine retained blocked rows after
work reconciliation. Design and independent review are in the separate
`outbox-disposition` worktree. No live rows are authorized for disposal by these
peer reports. Successful work reconciliation does not prove transport non-commit.

## No inferred fixes

- A reply addressed to the prior author handle after reassignment intentionally
  rejects (routing.ts); sender/parent membership also remains enforced. The
  reported hop-limit refusal has no exact tool result. No blind new-thread resend.
- Codex hooks cannot create a root before its MCP shim. Initial rejection followed
  by success is possible ordering, not a proven explanation of the remote report.
- SessionStart authority publication on Linux is synchronous; the JavaScript
  deadline cannot interrupt that synchronous section, but can expire before it
  during imports/stdin. External interruption remains separate. Load alone does
  not prove which path occurred.
- Disk waits correlated with three loopback failures on November27, but the IO
  issuer and universal cause remain open in issue22. No kernel/durability changes.

Historical registration and IPC failures, native wake, physical subnet, unattended
reboot and day-long delivery acceptance remain open.
