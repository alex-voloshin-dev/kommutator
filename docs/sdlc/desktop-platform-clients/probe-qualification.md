# Disposable native probes — qualification record

Date: 2026-12-03 UTC. Scope: diagnostic experiments only; not native Kommutator support.

## Desktop metadata probe

Source: [probe](../../../spikes/native-desktop-probe/README.md).
Independent correctness/security review, external review and QA completed. External
review first rejected advertising a legacy protocol revision without batch support.
The revision was removed and a regression added. A subsequent review found lossy UTF-8
fingerprinting of unpaired surrogates; lossless JSON serialization and a regression fixed it.
Final focused suites: 16 Linux and 16 native Windows process tests passed, using Node
26.13.0. MCPB 2.1.2 manifest validation passed. Archive contents match the reviewed source.

The first QA suite had 11 passes and one cancelled case at 5 seconds. Its cause remains
unknown. Actual ten-minute expiry and kernel backpressure were not measured; bounded
output-drain tests do not replace them. Actual desktop calls and metadata provenance remain
unqualified. The user postponed A/B/A chat tests to Friday, December 4.

## Native OS primitives

Source: [Windows experiment](../../../spikes/native-platform-probe/README.md).
Independent security review and two external review rounds completed. The final external
review approved without findings after cleanup was narrowed to retain failed runs and
unexpected entries. The experiment uses synthetic files and its own child processes only.

**Not executed or compiled on Windows.** Two prerequisite PowerShell calls failed with
WSL `UtilAcceptVsock:281: accept4 failed 110`; the final recorded failure was
2026-12-03T00:46:57.807491Z. An earlier policy-list call returned Undefined at all scopes;
this is not an effective-policy verdict. No execution-policy bypass, WSL restart, production
service change or native daemon activation was performed. Read-only source approval does
not prove singleton locking, process birth, pipe ACLs or remote-client rejection in practice.
Resume this isolated experiment when interop works, subject to the existing execution policy.

## Repository gate and publication boundary

Ordered build and typecheck passed twice. Both full test attempts stopped in unchanged hub
suites: protocol 41 passed in each; hub 270 passed/6 failed, then 274 passed/2 failed.
Later workspace packages did not run. Timeouts and a diagnostic shutdown-duration assertion
remain unexplained. Focused successes and resource-pressure snapshots do not establish causes.
The final fingerprint change has focused Linux/Windows coverage, not a green full gate.

These results authorize bounded diagnostic preparation only. Keep the PR draft; do not
merge, release, restart services or claim native platform qualification from these probes.
No production identity, hub key, message content or application configuration was read by
the diagnostic server. Private raw logs remain outside the repository.
