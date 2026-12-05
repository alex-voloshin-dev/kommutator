# Disposable desktop authority probe

This is an experimental diagnostic MCP extension, **not a Kommutator client**. It never
connects to a hub, registers a session, reads an inbox or acknowledges/sends a message.
It has no application-level filesystem, network, shell or environment-variable access.
Node necessarily loads the extension's source. The only imported module is `node:crypto`.
No dependencies or installation script are required.

## Purpose and limits

Use two new synthetic **Claude Desktop Chat** conversations, A and B. Call
`probe_identity` with no arguments in A, B, then A. Compare the returned
`probe_instance` and candidate fingerprints. Equal candidate values have equal HMACs
only within the same process instance; different processes use different random keys.
If instances differ, equality across them is **inconclusive**, not proof of distinct chats.

Only fixed candidate fields in tool-call `params._meta` are observed: `sessionId`,
`threadId`, `session_id`, `thread_id`, `conversationId`, `conversation_id`, and the two
session/thread fields in `x-codex-turn-metadata`. Missing fields remain missing. Unknown
fields/keys and values are not logged or returned. Raw candidate strings are never emitted.
Strings must be nonempty and at most 200 UTF-8 bytes to receive a fingerprint; other
values produce a type/presence record only. HMAC input is the JSON string representation,
preserving distinct unpaired UTF-16 surrogates rather than collapsing them through UTF-8
replacement. Tool arguments cannot choose any identity.

The response reports actual Node version/platform/architecture and negotiated MCP revision.
It does not echo clientInfo, paths, prompts, environment variables, credentials or raw
metadata. Record the installed application's build separately from native package metadata.

Fingerprints are diagnostic correlations, **not authenticated conversation authority**.
The probe does not validate vendor provenance, projects, owner lifecycle or forks. Synthetic
metadata tests exercise this observer only. Missing Claude-specific fields do not establish
that no alternative supported authority channel exists. Native daemon startup/singleton
and secure IPC require a different test after chat authority is established.

## Build and test

From the repository root, using its pinned Node 26.13.0:

```sh
node --check spikes/native-desktop-probe/server.mjs
node --test spikes/native-desktop-probe/server.test.mjs
python3 spikes/native-desktop-probe/pack.py /absolute/new-output.mcpb
```

The packer includes exactly four files and refuses to overwrite an existing output. ZIP
timestamps/order/modes are fixed. Its small manifest assertions are not a substitute for
validation against the vendor's MCPB schema and real desktop import. The manifest requests
Node >=20 using the host's node runtime; only actual tested versions may be reported as
qualified. A declared OS or Node range is an execution constraint, not native certification.

## Manual controlled installation

After independent source/security review and tests, use Claude Desktop's supported custom
extension flow: Settings → Desktop app → Extensions → Advanced settings → Install Extension.
Select the reviewed `.mcpb`. Keep trust prompts in the application's UI; do not bypass policy.
Use this separately named extension; do not replace Kommutator or import a WSL profile.

Call the tool once in each of A, B, A. Share only its diagnostic result, not full chat logs.
Check `platform` is `win32` for a native Windows result; Linux output is not Windows evidence.
`authority_established` deliberately always remains false. Close/restart observations need
their own continuity design because each process gets a fresh HMAC key.

Disable/remove only this diagnostic extension after the run. There is no server-side file,
database or credential to clean up; the host may retain ordinary tool results in those test
chats. Delete the synthetic chats through the host's normal UI when no longer needed.

## Resource and protocol boundaries

- Newline JSON-RPC only, 64 KiB maximum input frame, 128 KiB pending input and 16 KiB response.
- At most 200 input frames, 100 diagnostic calls or 10 minutes per process. The 100th call
  returns remaining_calls=0, then ends the process. Host automatic restart is a new instance.
- Output backpressure pauses input; a blocked output during shutdown gets at most one
  additional second before forced exit. Termination does not prove a response was read.
- Limits terminate with static stderr reason; remaining queued requests may be unanswered.
  A timeout or missing output is inconclusive. No raw frame is included in errors.
- Supported MCP revisions: 2025-06-18 and 2025-11-25. Older and unknown versions receive
  2025-11-25 as the server's proposed version; a client that does not support it must
  disconnect. Initialize and initialized precede tool calls. Older revisions are not
  advertised because the observer does not implement their JSON-RPC batch support.
- Request IDs must be nonempty strings up to 200 UTF-8 bytes or safe integers, and cannot be
  reused within the process. Batch requests and null/fractional IDs are unsupported.

Reference: [MCPB manifest](https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md).
MCP [2025-06-18 changes](https://modelcontextprotocol.io/specification/2025-06-18/changelog)
removed JSON-RPC batching; this probe deliberately supports only the non-batch revisions above.
