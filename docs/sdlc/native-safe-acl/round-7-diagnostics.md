# Round 7 — exact Darwin fixture diagnosis

On 2026-12-05 the user explicitly authorized two additional review rounds, extending the total budget from six to eight. Round 7 resumes from clean reviewed source `7488ff9`; the original Mac 24/25 result and local CLI failures remain evidence. No merge or release is authorized.

The first step adds bounded requested-entry and OS-observed ACL diagnostics for the disposable fixture only. Each listing has a five-second timeout and 8 KiB output cap. The failing assertion now names its requested entry list. Runtime classifiers and permission rules remain unchanged. A successful chmod command alone does not establish that the OS stored the requested list without normalization; target evidence must distinguish fixture normalization from a classifier defect before correction.

Target diagnostic execution is pending. No native support or full-gate success is claimed by this diagnostic change.
