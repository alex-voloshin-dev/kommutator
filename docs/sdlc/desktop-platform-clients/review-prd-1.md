---
type: review
feature: desktop-platform-clients
status: complete
target: docs/sdlc/desktop-platform-clients/prd.md
iteration: 1
verdict: approve
review_decision: proceed
date: 2026-12-04
findings: []
---

# Native CLI and shared Desktop PRD amendment

The latest user instruction authorizes native Windows/macOS Claude CLI and Codex CLI,
and Windows Claude Desktop as an explicitly shared source across chats. This supersedes
the previous no-shared-source requirement, without weakening CLI conversation authority.

Independent amendment review approved with no blocking findings. The external product
lens returned approve with no findings. Handoff schema and whitespace checks pass.
R12–R16 make opt-in, source/project scope, common receipts/operation history, visible
labeling and revocation testable. Windows/WSL isolation remains mandatory.

Assumptions: initial engineering architectures remain Windows x64/macOS ARM64; additional
architectures require their own qualification. All chats/modes with access to the shared
extension share its authority. Real native evidence gates support/release claims, not
authorization to implement. Architecture must specify admission/recovery/epochs before
behavior changes. No native support, production rollout or service change is claimed.
