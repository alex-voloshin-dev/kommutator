# Native client contract reservation — review round 2

Source verdict: approve. Independent QA and full hosted qualification passed on
`be32acb4f3b0531df3a87087c152c28e1324855f`; the earlier local full gate remains failed.

Independent correctness/API, security and external review examined N01's separate
experimental protocol subpath and the DESIGN/PROTOCOL amendment. The first correctness
review found that persisted profile descriptors incorrectly required the fresh random host
suffix. Migration must preserve an existing valid host identity. The corrected descriptor
accepts existing Ident values, while FreshNativeHostId separately constrains new creation.
Compatibility and boundary tests cover this distinction. The second correctness and
external reviews approved with no remaining findings; security approved the isolated
candidate boundary. A possible regex/newline concern was tested and not reproduced.

Independent QA strengthened protocol cases and passed 53 tests. Active hello, method tables,
runtime4 and schema6/8 remain unchanged; reserved5/7/9 and experimental parsing do not
activate handlers or grant authority. Exact activation/retry storage formats and runtime
checks remain subsequent implementation tasks.

The original full candidate run had 1083 passing and eight failing CLI tests with IPC-hello
timeouts. Focused candidate and independent baseline passes do not explain those failures.
See implementation.md and qa.md. No timers/assertions were relaxed and no services changed.
