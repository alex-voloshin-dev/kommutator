# Consumer documentation review

Date: 2026-12-01. Scope: README, product overview, architecture guide and quickstart.
Documentation only; no runtime behavior, plugin assets or version changes.

## Goal

Help a new external reader understand the product before installing it. The operator
requested diagrams, tables and a multi-agent topic example rather than a two-agent demo.
The worked example uses five independent sessions and three topics; it is illustrative,
not live acceptance evidence.

## Independent review and verified findings

| Lens | Verified finding | Resolution |
| --- | --- | --- |
| New-reader comprehension | Quickstart's one-plugin-per-computer wording contradicts mixed-vendor use | Clarified one installation per application; shared configuration/daemon applies under one OS user |
| Contract/security | Blanket FYI wake suppression omits explicit human override | Qualified agent-origin FYI and retained the DND boundary, checked against hub routing |
| External technical, round 1 | Quickstart omits bundled Node's libatomic dependency | Added libatomic.so.1 / Ubuntu libatomic1, verified against INSTALL and PLUGIN_BUILD |
| External technical, round 1 | Sequence conflates inbox listing, read and hook receipts | Diagram now shows explicit read committing before its response; separate text explains listing and hook acknowledgement |

No substantive findings were discarded. The bulk-reader claim that SECURITY.md was
absent was checked and rejected: the canonical file exists at the repository root.
The correct root-file links are retained.

Checked clean: subscriber counts and sender exclusion, audience versus reply threading,
board CAS and explicit notification, identity boundaries, local/shared state, hook versus
native delivery, plaintext/shared-key trust scope and platform qualification limits.

## Validation

- 58 local Markdown file/heading links checked; no broken targets.
- All six Mermaid diagrams rendered with Mermaid CLI and Chromium. The first render
  found a sequence-text semicolon parsing error; it was corrected and rerendered.
- Visually inspected the topic membership and deployment diagrams as PNG images.
- `git diff --check` passed.
- Documentation-only change: no application tests, benchmarks or service restarts required.
- No live multi-agent execution is claimed. Historical qualification remains separate.

External technical round 2 returned **approve**. Its remaining minor finding was verified:
the LAN runbook is Windows/WSL2-specific. README and Quickstart now label that scope and
disclose the missing native Linux LAN runbook rather than implying its commands apply.
The first round-2 invocation failed because another session updated the installed Agentic
Forge cache from 2026.11.21 to 2026.11.22; it produced no verdict. The current installed
reviewer was then used successfully.

Hosted branch 46792385400 and PR 46792391814 failed at the unchanged dependency audit,
before build/tests, reporting high ws and critical cross-spawn advisories. Secret scans
passed. No manifests, lockfiles or runtime source changed; follow-up is tracked in
[issue 48](https://github.com/alex-voloshin-dev/kommutator/issues/48). These failed release
gates are not represented as passing documentation or runtime qualification. This change
publishes explanatory Markdown only and does not qualify a release, alter the audit gate,
update installed clients or restart services.

## Mermaid and cross-document link follow-up

The subsequent documentation request replaces the remaining DESIGN topology, local-state
and repository-tree text diagrams with Mermaid. Method signatures, commands and output
examples remain code blocks. A fresh independent semantics/link reviewer approved the
four-file change with no actionable findings. All three new diagrams rendered with
Mermaid CLI/Chromium, and the topology was visually inspected.

A CommonMark-token-based audit covered 322 tracked Markdown files and 723 local links,
including heading fragments, reference links and knowledge-vault links. It found no
remaining missing paths or anchors after 18 repairs: one obsolete README section,
one malformed cross-document wikilink and sixteen file URLs using editor-only `:line`
suffixes. The literal `[[wikilinks]]` code example is not a link. Historical review
finding metadata remains unchanged; its links now explicitly refer to current files.
External web URLs are outside this local cross-document audit.

No Unicode box-drawing diagrams remain in tracked Markdown. `git diff --check` passed.
This follow-up remains documentation-only, with no application test or deployment claim.
