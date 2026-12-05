---
title: "Independent Windows and WSL daemons"
type: note
tags: ["decision", "platforms", "desktop"]
---

# Independent Windows and WSL daemons

User decision: native Windows and WSL are independent execution environments, including when both run on the same physical computer. Each environment must run its own per-user/profile daemon with independent IPC, runtime lifecycle and local state. Multiple Codex and Claude sessions within one environment share that environment's daemon. Do not discover, reuse, restart or upgrade the other environment's daemon as a fallback. Both connect independently to the existing hub; do not collapse their session identities based on a shared physical hostname. WSL distributions remain separate environments.

This is a requirement, not a claim of implemented native Windows support. Implementation and coexistence acceptance belong to docs/sdlc/desktop-platform-clients/plan.md (T03, T06, T09); research records the agreed boundary. Verify simultaneous message exchange, independent restart/update and no shared mutable state. Cross-environment daemon unification is out of scope.

Related: [[architecture-map]], [[codex-root-identity]], [[vendor-evidence-gates]].
