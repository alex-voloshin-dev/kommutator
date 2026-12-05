# Isolate native addon symbols

Actual Darwin run [47470319646](https://github.com/alex-voloshin-dev/kommutator/actions/runs/47470319646), source `f3a6af6`, proves load-order interposition. The ordinary production-first pair ignored testing faults/barriers; the testing-first pair consumed them in production writes. The isolated hidden-visibility pair preserved production success and testing faults/barriers in both orders. Selected exported/weak symbols and exact controls are retained in `darwin-symbol-binding-evidence.json`.

Unix addon compilation now hides internal symbols while preserving explicit NAPI registration exports. Windows flags are unchanged. The bounded Darwin control now requires the ordinary pair, as well as the isolated comparator, to hide N03 exports while retaining both NAPI entrypoints and satisfy both load orders. Prior ordinary failures remain evidence; the comparator did not qualify the original suite.

The memory runner now links the real profiles source and required Windows bcrypt library; Windows object output is a directory for multiple translation units. That lane remains N02 behavior coverage, with N03 ASan qualification pending. No ACL policy or runtime API changes are included.

Validation before independent review: ordered workspace build, typecheck and tests passed (1,132 tests); Linux native rebuild and facade typecheck passed; focused profile and memory-harness tests passed 32/32; both Linux load orders passed fail/pause isolation controls. Logs are retained under permanent task state `n03-round2/visibility-*`. Actual Darwin execution of the changed ordinary build and Windows memory-link integration remain pending. No SDK/ASan runtime issues are changed or claimed resolved.
