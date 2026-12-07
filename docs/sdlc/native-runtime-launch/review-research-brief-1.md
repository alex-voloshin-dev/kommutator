---
type: review
feature: native-runtime-launch
date: 2026-12-06
artifact: research-brief.md
iteration: 1
decision: revise
---

# P03 research review, round 1

The research brief passed YAML/handoff parsing, but the independent skeptic and external reviewer returned **changes**. `af.py review-decision --verdict changes --iteration 1 --gate-green yes` returned `revise`. This is the first review result; later approval does not erase it.

| Lens | Finding | Resolution in draft |
| --- | --- | --- |
| Independent skeptic | The fixture listed public manifest/target/expected values but said only the public key and signature would persist. | Persist all nonsecret inputs and expected results; exclude the private key. |
| Independent skeptic | `tech-design.md#qualification` was a broken anchor. | Point to `#traceability-and-validation`. |
| External review | Local Claude Desktop `.mcpb` and owner-uploaded allowlist registry are different installation/provenance routes. | Split both in the Desktop cell and keep both blocked. |
| External review | Six user-reported probe calls support a common observer, not independently one MCP process or routing topology. | Correct count and evidence limit. |
| External review | OpenSSL `pkeyutl` may treat input as a digest unless raw mode is selected. | Specify digest-input or raw-input hashing explicitly. |
| External review | The Apple symbol page alone did not substantiate MGF1/salt behavior. | Add signing guidance and a header reference; retain exact target-SDK/vector gate. |

No installation, native execution or production-signing operation was performed. All five native trust cells remain blocked.
