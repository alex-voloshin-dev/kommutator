# ADR 001 — bootstrap trust before Node load

Status: accepted design; implementation and target qualification pending.

## Context

N05 extends the existing content-addressed plugin bootstrap. Hashes from a replaceable manifest are not publisher authentication, and loading an addon to verify itself is circular. Consumers cannot require Git, compiler or global Node.

## Decision

Package a minimal native bootstrap, authenticated by the qualified vendor installation artifact or exact approved publisher entry, with embedded exact raw-manifest digest allowlist. Compile a stable approved release public key into addon before hashing the addon into the manifest; sign exact domain-separated manifest bytes separately, then compile exact manifest digest into bootstrap. Bootstrap and detached signature stay outside payload closure. The addon verifies signature independently on every stage/open/restart and mints RuntimeAuthority only after closure validation; it never embeds the digest of a manifest containing itself. Share native verification source with addon, but bootstrap executes no payload dependency before verification. The native entry is an extension of the existing bootstrap boundary, not a service or independent installer. Actual distribution trust and any signing/notarization prerequisites remain per-cell release gates.

## Alternatives considered

1. Existing JS bootstrap under host/global Node: smallest engineering change, but requires an already trusted Node and cannot authenticate initial addon/Node from an untrusted manifest. A host-bundled trusted loader could satisfy this on a qualified cell; current cross-cell evidence does not establish that facility.
2. OS publisher verification for every payload: useful distribution assurance and may be needed by host policy; adds platform-specific certificate/notarization lifecycle and does not alone pin every JS/resource byte. Exact-manifest pin still supplies closure integrity. Do not accept any valid publisher.
3. Separate installer/service: can provide stable privileged paths, but adds install/consent/ownership complexity and consumer prerequisites with no current necessity. Defer unless an actual host policy requires it.
4. Bootstrap-only verification, removing autonomous addon stage/open: avoids release-signing infrastructure, but would narrow the planned private facade to already-established bootstrap capabilities and require a reviewed restart/authority-transfer design. It is the preferred fallback for a future scope amendment if protected signing cannot be supplied, not an unauthenticated implementation of current API.
5. Self-signed/self-hashed bundle: easy offline packaging, but supplies no independent trust root. Rejected.

## Consequences

Bootstrap must itself arrive through a genuinely trusted route; it cannot prove its own authenticity. Exact bootstrap pins and a fixed addon public key avoid online PKI but add a protected offline release-signing prerequisite; that infrastructure/key approval is not claimed available. No private keys in source, consumer artifacts or unprotected CI. New trusted distributions explicitly rotate/revoke roots; installed offline versions cannot learn revocation automatically. New unknown/revoked selection is blocked without mutation. Older unknown selection fails closed. No downloads during ordinary use. Native entry requires new reviewed file/build seams and target tests; N05 remains dormant until those gates pass.

The initial native-bootstrap-to-Node transition is separately constrained: fixed verified bundled Node/controller, no caller flags/entrypoint/argv, fresh bounded allowlisted environment, verified cwd and qualified OS loader policy. N05 uses a private fixed controller path; production lifecycle and any later vendor stdio route remain explicit integration gates. Poisoned NODE_OPTIONS/NODE_PATH and platform-loader controls must prove unmanifested preloads do not execute before that controller.
