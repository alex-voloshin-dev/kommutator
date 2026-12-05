# Native desktop feasibility — first selected cell

Observation date: December 3, 2026 UTC (December 2 in America/New_York).
This follows the user's authorization to proceed with the next stage, then explicit
selection of **preparing Claude Desktop installation on this Windows host**.
It does not authorize a claim that the native client implementation exists.

## Scope and decisions

- First available cell: native Windows x64, Claude Desktop **Chat** with a local MCP
  extension. Cowork and Claude Code inside the desktop application are different cells.
- Prepare the signed installer and a bounded two-chat probe procedure. Human sign-in
  and any application trust prompts remain in the application's own UI.
- Windows and WSL keep independent configuration, runtimes, databases and host IDs.
  Do not copy the working WSL Kommutator profile or hub credential into a probe.
- The user subsequently installed Claude and reported sign-in. The agent did not launch
  the installer or inspect authentication. No global MCP configuration, production
  service change, message access, native daemon activation or release occurred.
- macOS and the OpenAI desktop cells remain untested. No accessible Mac was established.
  Availability of an app on another machine remains an input, not an assumed resource.

## Observed inventory

See [sanitized evidence](../../../spikes/evidence/2026-12-03-native-desktop-preflight.json).

| Cell | Evidence | Meaning |
| --- | --- | --- |
| Windows | Windows 11 Pro 26H2, build 26300.10075, X64; native PowerShell inventory | A Windows test host is reachable from WSL |
| Target desktop apps | No matching entries in 137 current-user Appx packages, 21 uninstall records, selected standard paths or matching running processes | No installed target build identified by this bounded search; not exhaustive absence |
| Native Node | Not found on the native PowerShell PATH or standard Program Files path | No standalone native runtime identified; does not establish what an installed extension will receive |
| WSL control | Node 26.13.0, pnpm 12.18.0, Codex CLI 0.172.0, Claude Code 2.1.333 | Existing Linux tools, not Windows desktop evidence |
| macOS | No inventory or remote access attempted | No native macOS result |

Inventory used OS/package/uninstall metadata and process product names, not conversations,
credentials, command lines or application configuration. The 137-package/21-record counts
are sanity checks that the enumeration returned data rather than a silent empty result.

## Prepared installer

The [official download page](https://claude.com/download) links to the Windows installer.
The latest-redirect endpoint returned HTTP 403 to the noninteractive downloader. This
failure remains recorded. A versioned vendor URL from the public
[WinGet manifest](https://github.com/microsoft/winget-pkgs/blob/master/manifests/a/Anthropic/Claude/6.28899.6/Anthropic.Claude.installer.yaml)
downloaded successfully instead.

- Prepared file: `Downloads\ClaudeSetup-6.28899.6-x64.exe` in the Windows user's Downloads.
- Version: 6.28899.6; this is the selected test installer, **not a claim of latest version**.
- SHA-256: `8dc26a3418d84959a831255ebbfb0fbb5ddaf2d908021a9433ae46f1222a6057`.
- Native Windows `Get-AuthenticodeSignature`: `Valid`, publisher `Anthropic, PBC`.
- The agent did not execute the installer. Its bytes and signature do not prove installation,
  authentication, MCP support in this build, or the version after automatic updates.

After the user reported installation/sign-in, a second read-only inventory observed eight
native Claude processes using the signed `AnthropicClaude/app-6.28899.6/claude.exe` binary.
Its product/file version is 6.28899.6. The uninstall registry instead reports 18.19841.1;
retain this discrepancy and record the app UI version in the probe rather than treating
these as interchangeable. No standalone Node executable was found in the bounded bundle
directory inventory; an embedded or extension-provided runtime remains unmeasured.

The [Windows deployment guide](https://support.claude.com/en/articles/12622703-deploy-claude-desktop-for-windows)
distinguishes the interactive installer from an MSIX deployment that includes Cowork's
service. The first Chat/local-MCP experiment does not require us to enable Cowork, change
virtualization settings or bypass a policy. Re-inventory the actual installed app version
after installation and before each evidence run.

## OpenAI desktop inventory follow-up

The user also reported installing ChatGPT Desktop. Native inventory found Appx
`OpenAI.Codex` 26.1123.12889.0 and primary runtime package 26.1201.1055.0, both x64.
The GUI binary is `ChatGPT.exe`; its PE version 158.0.8127.89 is not substituted for the
application package/UI build. Native `codex.exe` children and a `codex-code-mode-host.exe`
descendant were observed with valid OpenAI signatures. This proves native backend processes
exist, not that a particular chosen conversation uses them. The
[documented Windows mode selection](https://learn.chatgpt.com/docs/windows/windows-app)
and per-call probe remain necessary. No mode or configuration was changed.

## Disposable diagnostic probe — built; application calls deferred

The [diagnostic spike](../../../spikes/native-desktop-probe/README.md) supplies a separately
named MCP extension, not the Kommutator production plugin.
Use the published [MCPB manifest format](https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md)
and the supported [custom-extension installation flow](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).
The first probe needs no hub, no credentials and no daemon. It tests the prerequisite
authority path before implementing or activating a native daemon.

The source passed independent security/correctness review, external review with fixes,
16 focused Linux process tests and 16 native Windows process tests. Manifest validation
passed with `@anthropic-ai/mcpb` 2.1.2. A private portable Windows Node 26.13.0 was verified
against the official archive SHA-256 and valid OpenJS Authenticode signature; no global
Node/PATH or app MCP configuration was changed. This tests native synthetic stdio, not
Claude/ChatGPT-supplied metadata or native Kommutator ownership.

The deterministic 15,498-byte archive is prepared in Windows Downloads as
`kommutator-desktop-authority-probe-0.1.0.mcpb`, SHA-256
`a8585fa56339a9466e75f01131cad5eb42f47cff1ca8f7aad2af654de8b3a833`.
The user deferred manual application testing to **Friday, December 4**. No automatic
installation, future job or scheduled probe was created. The package has not been
installed through the application by this session.

The extension exposes only a diagnostic tool with no identity-selecting arguments.
It must not read files, list real inboxes, acknowledge messages, send messages, open network
connections, invoke a shell, change settings or register a session. All tool outputs are
clearly labeled diagnostic observations rather than authenticated identities.

Capture only an allowlisted, bounded projection: protocol version, actual
Node/platform/architecture, random probe-instance ID, request ordinal,
presence/type of candidate metadata and per-run HMACs of candidate identity values.
Do not retain raw metadata, prompts, project paths, authentication fields, environment dumps
or arbitrary strings. Client name and model-generated arguments are not authority.
Unknown metadata structure is an investigation gap; inspect schema/field names separately
under a reviewed redaction rule, not by dumping the complete object.

The implemented observer deliberately does not echo arbitrary `clientInfo` strings;
obtain the actual application build from inventory/UI instead. It negotiates only MCP
2025-06-18 and 2025-11-25; an older/unknown client must accept the offered supported
version or disconnect. It does not claim legacy batch-protocol support.

The HMAC key exists only in process memory; fingerprints from different probe instances
cannot establish continuity. This deliberately limits cross-restart conclusions. A future
cross-restart identity experiment needs a separately reviewed continuity protocol, not an
unrecorded stable key or raw-ID log. A shared MCP process is itself an observation, not
an assumed property of Claude Desktop.

Use two new synthetic chats with no project documents attached. Disable the diagnostic
extension after the experiment and remove only its own package/data. Do not remove or
rewrite any existing MCP configuration. Actual app trust prompts must be approved in UI.

## Ordered acceptance procedure

| Step | Required evidence | Stop condition / limitation |
| --- | --- | --- |
| 1. Install/sign in | Actual app build and native process environment | User login or policy blocks; no credentials in reports |
| 2. Review/build diagnostic package | Source/security review, process tests, archive hashes and manifest validation | Do not install an unreviewed or malformed probe |
| 3. Initialize in Chat | Negotiated MCP version and actual process platform/runtime | WSL subprocess is not native Windows; unsupported runtime remains a gap |
| 4. Call from A, B, then A | Same-instance comparison if shared; per-call candidate identity stability and separation | Missing identity or same value across distinct chats rejects session-addressed integration |
| 5. Switch/resume A | Stable chat binding while switching; distinguish transport restart | New process/HMAC epoch makes cross-epoch comparison inconclusive |
| 6. Adversarial arguments | Model-supplied IDs cannot select the identity; missing/conflicting metadata fails closed | Synthetic server fixtures test our adapter, not what the app actually sends |
| 7. Establish trusted project/lifecycle | Supported native provenance for project selection and conversation retirement | Ordinary Chat may lack it; no cwd or app-wide mailbox fallback |
| 8. Restart/close app | Versioned runtime/lifecycle observations with separately reviewed continuity capture | Transport completion alone is not daemon lifetime or conversation continuity proof |

No tool execution means no transport result. Successful initialization means transport
only. Distinct ID-shaped values do not prove their provenance, root/subagent semantics,
project authority or lifecycle. Each requires a documented vendor contract or a qualified
host integration and negative cases. If unavailable, report the cell as unqualified and
recommend the proven coding-client route; do not silently share a mailbox.

After authority is established, a separate native implementation/qualification step tests
singleton launch, process birth, private IPC, parent exit, concurrent Claude/Codex clients
and Windows plus two WSL distributions. This inventory cannot satisfy that gate.

## Result at December 3 preparation

T01 has a selected first machine/application and authorization for preparation. The user
reported installation/sign-in, and the running binary was independently inventoried.
T02 has a reviewed diagnostic package and native synthetic transport evidence; actual
application tool calls remain pending Friday. No application transport, chat-identity,
project-authority or daemon-singleton cell is qualified yet.
The bounded reconnect design can proceed independently; see [its contract](reconnect-contract.md).

## Preserved failures and delivery gate

The initial focused probe run had 11 passes and one cancelled A/B/A case at the unchanged
5-second limit. Later focused and final suites passed; its cause is not established.
External review found a falsely advertised legacy batching revision, then a lossy
unpaired-surrogate hash edge. Both were fixed with behavioral regressions before packaging.

Ordered repository build/typecheck passed twice. Full tests stopped in the unchanged hub:
first 270 passed/6 failed, then 274 passed/2 failed; each protocol suite passed 41 tests,
and later workspace packages did not run. Failures include database/setup timeouts and a
diagnostic shutdown duration assertion. Their causes are not established. A sampled
resource-pressure snapshot is not causal attribution. No further blind full retry or
deadline increase was made. The final lossless-hash delta has focused Linux/Windows
coverage, not another green workspace gate. Product merge/release qualification remains
unsatisfied; approval here is limited to the disposable offline diagnostic artifact.

## Independent Windows primitive preparation

A reviewed [synthetic OS experiment](../../../spikes/native-platform-probe/README.md)
is ready for process-birth, exclusive file-lock and named-pipe checks. It has not been
compiled or run: two prerequisite PowerShell calls failed at the WSL interop boundary
with `UtilAcceptVsock ... accept4 failed 110`. This is not a PowerShell policy denial
or a failed Windows primitive result. No policy bypass or host restart was attempted.
See the [qualification record](probe-qualification.md) for review and preserved failures.
The Friday instructions are prepared separately in Windows Downloads as
`Kommutator-desktop-probe-Friday.txt`; neither app's MCP configuration was changed.


## December 4 user-run application results

The user supplied Code A/B/A and Chat A/B/A results: one shared probe instance,
ordinals 1–6, Windows x64, Node 24.23.0 and protocol 2025-11-25. Code had object-shaped
`params._meta` without allowlisted IDs; Chat did not have object-shaped `params._meta`.
The latter does not distinguish omission/null/scalar/array. These are user-reported tool
results, not direct wire capture; the application's current build was not re-inventoried.

This establishes successful diagnostic tool calls on the reported surfaces and evidence
of a shared extension process. It does not establish per-chat authority or the mechanism
called `remote-devices` in generated prose. Application testing is no longer wholly pending;
the independent Code-owned MCP/hook path and project/lifecycle qualification remain pending.
See [evidence](../../../spikes/evidence/2026-12-04-claude-desktop-authority.json) and
[research follow-up](research-brief.md#december-4-follow-up--observed-shared-extension-versus-code-owned-mcp).
