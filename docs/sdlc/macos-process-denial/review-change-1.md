# macOS process-denial diagnostic review

Verdict: approve after two minor corrections. Independent security/correctness review and
external code review found no blocking source issue. The external lens identified that
an early diagnostic failure could suppress the ordinary suite and that synchronous calls
could delay the timer until it was cleared. The ordinary suite now runs first; monotonic
checks enforce the shared success deadline after each call and before final success.

Independent follow-up review approved those corrections. Two actual slow-child controls
passed locally and are included in every matrix cell. Linux native build and 15 ordinary
tests passed. The shared native harness baseline succeeds and denial mode refuses on the
Linux control; this is not macOS qualification. Actual target compiler, sandbox utility,
policy behavior and denial remain pending. Deprecated sandbox policy is diagnostic-only;
no production dependency, privilege or host policy changes are introduced.
