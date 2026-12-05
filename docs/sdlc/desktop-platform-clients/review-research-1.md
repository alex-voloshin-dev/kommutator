---
type: review
feature: desktop-platform-clients
status: complete
verdict: approve
review_decision: proceed
date: 2026-12-04
---

# Research review

Independent repository/platform and vendor research informed the brief. A separate
skeptic checked source claims, identity boundaries, platform scope and evidence limits.
The external research lens returned approve with three minor findings.

Resolved findings:
- Added trusted project-context bootstrap to feasibility, including workspace-less
  chats and extension-cache cwd; separated lifecycle bootstrap from delivery hooks.
- Added the exporter source supporting Darwin/ARM64 acceptance.
- Removed the uncited installed CLI wrapper/version observation and replaced the
  historical claim with the documented root-identity contract.

The independent skeptic rechecked the revised brief and approved it, including the
extension-led provisioning preference. The external lens was not rerun after these
minor fixes; its initial verdict was approve. Handoff schema validation passes and
review-decision returned proceed.

This approves research quality only. No native GUI capability was exercised, no runtime
was changed, and implementation remains subject to the explicit discussion/design gates
in [the plan](plan.md). The document remains a discussion draft.


## December 4 evidence amendment — one review round

Two independent research tracks examined Code-owned stdio/hooks and ordinary Chat/MCP Apps.
A fresh independent skeptic approved with two minor evidence-wording corrections: use
`any_allowlisted_identity_field_present: false` to encode none present, and describe the
observed runtime as the probe process runtime, without claiming how it was provisioned.
Both corrections were applied. The external research reviewer returned approve, no findings.
The prior December 2 scope statements above are historical; the brief now incorporates
user-reported six-call evidence and distinguishes it from direct wire capture.

The research handoff parses, local linked paths resolve, JSON evidence parses and diff
whitespace checks pass. review-decision returned proceed for approve/iteration1/gate-green.
This documentation-only amendment does not repeat runtime qualification or alter config.
PR59 remains draft. Its previously pushed head429a43b had successful Linux and secret CI
checks when inspected; that does not establish CI for this new documentation commit or
explain prior local test failures. No production release or service change occurred.
