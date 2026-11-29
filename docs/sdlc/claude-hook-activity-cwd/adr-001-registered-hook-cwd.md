---
type: adr
feature: claude-hook-activity-cwd
status: accepted
date: 2026-11-29
---

# ADR 001: Consume registered cwd for Claude plugin activity hooks

## Context

Plugin Claude activity hooks already verify SessionStart authority but retain activity cwd
when constructing IPC hello. The established-owner daemon fence then rejects a different
activity directory while MCP still works using saved cwd. The reported synthetic fixture
supports this mechanism, not the original attribution of report 550.

## Decision

For non-SessionStart Claude plugin hooks, project only verified saved cwd into the fresh
hook hello alongside its existing generation projection. SessionEnd uses its captured
pre-retirement authority. Preserve current identity/policy/project assertions, payload
conflict inspection, manual/Codex behavior and every daemon fence. This contract was
recorded in DESIGN §19 before implementation; independent skeptical, security and
external design reviews approved it. See the tech design for the evidence and limits.

## Alternatives considered

| Alternative | Benefit | Reason rejected |
| --- | --- | --- |
| Continue rejecting activity cwd changes | Smallest behavior surface and conservative changed-context handling | Conflates activity location with owner migration despite valid SessionStart authority and working MCP |
| Replace the hello with the saved registration | Aligns all fields with MCP recovery | Can reuse stale hook PID, endpoint/policy or explicit project assertions; unnecessarily broad authority replay |
| Permit changed cwd in daemon binding | Handles all callers centrally | Weakens the shared owner/project fence, includes manual callers and can enable project retargeting |
| Register a new owner/project from the activity hook | Makes activity directory independently usable | Later hooks do not establish SessionStart authority; creates lifecycle and membership migration beyond the request |
| Also switch conflict checks to saved cwd or scan both | Could align checks with saved context or catch both contexts | Changes the existing conflict boundary or adds hook I/O; keep payload-scoped checks in this narrow repair |

## Consequences

Existing authority remains the source of owner cwd, while current hello fields continue
to carry current assertions. Conflict settings at the activity directory can still suppress
delivery; that is a retained conservative limitation. SessionStart and daemon validation
remain strict, so this does not enable migrations or repair missing/stale authority.
No schema/runtime-contract change, retries or extra diagnostic I/O is expected. Release
qualification and historical incident attribution remain independent gates.
