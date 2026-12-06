# N05 standalone parser QA

Status: parser checks passed; production and target-host gates remain open.

Source: initial implementation `6ee19d6d5fcb20e4522551a0d2a6f8b6f292b4b3`;
final corpus and BOM revision `658cc6215c17b8a3b7e01348047d0456afee39ef`.

Independent QA compiled the standalone C++ driver with strict C++17 warnings,
ran 16 additional native edge cases, and found a BOM mismatch: native rejected
the BOM while the advisory TypeScript decoder accepted it. QA's ordered build
and typecheck passed. Its full workspace test run had one unchanged CLI
`ipc.hello` timeout: CLI 415/416, workspace 1,131/1,132. The isolated timeout
test later passed 2/2, but that did not explain the original failure.

The BOM mismatch was fixed before the final maintainer verification. The final
strict C++17 compile passed; the standalone corpus and existing codec tests
passed 5/5. The corpus contains 30 records and compares returned native fields
on accepted records. The final ordered workspace build, typecheck, and test
commands passed: protocol 53, hub 304, agentd 359, CLI 416 (1,132 total).
This later pass does not explain QA's earlier `ipc.hello` timeout.

No local crash or sanitizer diagnostic was run. No macOS or Windows compiler
result, native worker read, authority bridge, or live vendor result is claimed.
