# P02 recovery-contract review, round 1

Verdict: **changes**. The DESIGN §19 amendment was not ready for handoff.
The independent contract/security skeptic and external technical lens reviewed
the first uncommitted diff against the approved N05 design. Both lenses were
read-only; no native diagnostics were run.

## Verified findings and disposition

| Severity | Finding | Correction in the next candidate |
| --- | --- | --- |
| Major | Selection revision was conflated with `RuntimeImage` identity. | Compare the caller's revision with the reread N03 envelope; compare image profile/generation/digest/contracts separately. |
| Major | Post-CAS cancellation, deadline, postcheck and JS settlement could lose uncertain attempt evidence. | Retain the original attempt and attempted revision; prevent OS submission and any fresh no-side-effect outcome. |
| Major | A proven never-resumed Windows child could remain suspended after attempt close. | Terminate only that retained child, preserve process/thread handles and credits until positive exit; possibly executed children remain observation-only. |
| Major | Read/observe deadlines, read slots and retained cleanup were incomplete. | Specify pre-admission absolute deadlines, two/process and one/profile read slots through delivery, open/observe bounds and final generation/deadline checks. |
| Major | macOS exact-child reaping omitted exclusive ownership, compatible `SIGCHLD` and pinned standalone-host qualification. | Gate the route on those facts and disable it when unproven. |
| Minor | `open` evidence and indefinite unknown outcomes were imprecise. | Separate current-tree verification from historical rename/durability and say unknown persists unless evidence resolves it. |
| Minor | N03 error mapping omitted exact source codes and mutation uncertainty protection. | Name source codes and preserve uncertain outcomes after side-effect submission. |

The skeptic confirmed N06-only selection publication, active contract 4/schema 6,
reserved 5/7 and Windows/WSL isolation. The external lens returned exit 1
(`changes`), not a failed invocation. This round does not qualify target
platforms, production activation or a release.
