---
type: review
feature: native-runtime-launch
date: 2026-12-07
artifact: research-brief.md
iteration: 3
decision: revise
---

# P03 research review, round 3

The independent skeptic approved the corrected OpenSSL digest/raw-input distinction. The external reviewer returned **changes** on two new points:

1. A signed bootstrap does not authenticate code that ran earlier. The current Codex MCP and hook definitions invoke `bin/launch`; each native route must inventory and authenticate command definitions and all pre-bootstrap scripts/launchers, or prove direct vendor handoff to the authenticated bootstrap. The brief now states this as an initial-trust gate in every matrix cell.
2. External pages and GitHub branch links were mutable. The brief now records the vendor-page retrieval date and pins MCPB and Apple header links to observed commit IDs. Vendor pages remain recheck-at-release evidence, not immutable snapshots.

This third review was not green. All five support cells remain blocked; no installer or native payload was executed.

The stock `af.py review-decision --verdict changes --iteration 3 --gate-green yes` returned `escalate`, reflecting the skill's default three-round limit. The user previously authorized up to six Agentic Forge review rounds for Kommutator; the parent maintainer confirmed that instruction applies to this P03 loop. The review continues under that explicit user override, without changing the tool result or calling this round approved.
