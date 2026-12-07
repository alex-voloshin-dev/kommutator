---
type: review
feature: native-runtime-launch
date: 2026-12-06
artifact: research-brief.md
iteration: 2
decision: revise
---

# P03 research review, round 2

The independent skeptic approved the six round-1 corrections and found no new blocking issue. The external reviewer returned **changes**: the OpenSSL instruction could imply `-digest sha256` on an already hashed input, causing double hashing. The brief now distinguishes precomputed digest input (`-pkeyopt digest:sha256`, no `-rawin`/`-digest`) from raw message input (`-rawin -digest sha256`), retaining explicit PSS, MGF1 and salt parameters. [OpenSSL documentation](https://docs.openssl.org/3.6/man1/openssl-pkeyutl/) was checked directly.

This second review was not green. No verification vectors have been generated or executed, and all five native trust cells remain blocked.
