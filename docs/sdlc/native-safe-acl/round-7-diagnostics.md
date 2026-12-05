# Round 7 — exact Darwin fixture diagnosis

On 2026-12-05 the user explicitly authorized two additional review rounds, extending the total budget from six to eight. Round 7 resumes from clean reviewed source `7488ff9`; the original Mac 24/25 result and local CLI failures remain evidence. No merge or release is authorized.

The first step adds bounded requested-entry and OS-observed ACL diagnostics for the disposable fixture only. Each listing has a five-second timeout and 8 KiB output cap. The failing assertion now names its requested entry list. Runtime classifiers and permission rules remain unchanged. A successful chmod command alone does not establish that the OS stored the requested list without normalization; target evidence must distinguish fixture normalization from a classifier defect before correction.

Actual Darwin job 145755898789 in run 47546409171 identified the failing duplicate-deny case. The requested two identical deny-delete entries were stored as one exact allowed deny-delete ACE. The reversed mixed list was also canonicalized back to deny-before-allow, so its earlier claimed reverse-order coverage was false. Selected observations are preserved in `round-7-effective-acl-evidence.json`; full raw output remains in permanent task state `n03-round2/ci-0d8c41c-macos.log`. The classifier correctly accepted the actual single permitted ACE. This evidence supports a fixture correction, not a policy change.

The corrective change uses indexed `chmod +a#` insertion and checks every stored ACE before invoking the classifier: exact count/order, numeric GUID, allow/deny tag and full listed permission/flag set. Directory `read` is normalized to its displayed `list` spelling only. Both duplicate and reversed cases remain mandatory. Normalization or an unexpected listing fails fixture construction rather than counting as classifier validation. All mutations remain within the owned disposable fixture. Runtime code is unchanged.

The corrective source is held for independent review before a further push. Actual indexed-insertion target behavior remains unobserved until that gate. No native support or full-gate success is claimed.

Local corrective checks: syntax/diff checks and Linux profile suite 26/26 passed. These checks do not execute Darwin indexed insertion; actual target evidence remains required after independent review.
