# N03 bounded foundation qualification

Reviewed runtime/test source: `50c4cf0c5587d9121519e1c0763f8bbd464c3aa4`. Round 7 independent review and external review approved without findings before push; the original findings and corrections remain in the design/source review records. The user authorized up to eight rounds; round 8 was not needed for this correction. This record is ready for parent exact-head QA and merge-gate assessment, not a production release.

Both first automatic hosted native runs [47546829539](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47546829539) and [47546821908](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47546821908) passed on that source with Node 26.13.0:

| Actual runner | Profile cases | Foundation cases |
| --- | --- | --- |
| Ubuntu 24.04 / Linux x64 | 26/26 | 15/15 |
| Windows Server 2022 / x64 | 23/23 | 16/16 |
| macOS 15 / ARM64 | 25/25 | 14/14 |

The Darwin policy fixture recorded macOS 15.8.2, SDK 15.5, Apple clang 17.0.0 (clang-1700.0.13.5), Darwin 24.6.0, ARM64 and Node 26.13.0. Its public-API feasibility reference is Apple Libc source `71bbe350ab79eef58113991d817ccc6165061a64`, not a claim that this source SHA identifies the deployed binary. Actual tests proved successful unknown flag mutation, changed serialized bytes and classifier refusal; private objects and unsupported ancestor forms remained refused. All ten real unsupported cases checked the stored count/order/GUID/tag/full listed permissions and flags before refusal. [Stored observations](round-7-target-acl-evidence.json) include two identical deny-delete entries and both mixed ACE orders. Linux actual-home and held-directory-identity growth tests passed; Windows behavior remained unchanged.

Both first hosted full/release checks [47546829565](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47546829565) and [47546821914](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47546821914) passed 1,132 workspace tests (protocol 53, hub 304, agentd 359, CLI 416), alongside build/typecheck/package checks. Secret scans passed. No manual retry was dispatched. Documentation-only final head still requires its own exact-head checks before merge.

Historical evidence remains intact: initial native37/38 concurrency failure; Darwin absent-ACL misuse; eight load-order interposition failures; the global ACL race-barrier mis-target; duplicate/reversed chmod normalization; and local workspace1130/2 (IPC reconciliation timeout and missing interrupted-stdin observation). The local failures were not replaced by hosted results or attributed to storage or timing. Earlier source221cdd1 had locally passed1132. Permanent logs and review outputs remain under task state `n03-round2/`, including `ci-50c4cf0-{native,release}-{pr,push}.log` and earlier exact-head logs.

Windows memory run47471023663 at earlier sourceb624983 verified real profile linkage, positive direct/descendant ASan canaries and N02 suite16/16 with empty real-stage report lists. This is not N03 profile ASan behavior coverage. Darwin memory diagnostics remained blocked by SDK/compiler context in that run and are separately owned. Actual second-account read/substitution attacks, N03 memory behavior, long-running, reboot, subnet, migration and vendor/client qualification remain open. No production imports, daemon activation, configuration or permissions were changed. No merge or release was performed by this engineering step.
