# N05 selected-runtime native parser slice

Status: standalone groundwork; no production activation or runtime authority.

This slice adds a bounded C++ parser for a `selected-runtime-v1` record. Its
only input is a byte view of at most 4 KiB plus the expected verified profile
ID. It performs no filesystem operation, opens no process, calls no JavaScript
and does not expose a Node-API entry point. The future retained worker read
will supply the bytes and call this parser before any runtime-image comparison.

The parser requires exactly six named root members, rejects decoded duplicate
and unknown names, checks the fixed format, lowercase UUID/digest spelling,
positive 32-bit version values and the expected profile ID. All values that
can be accepted are ASCII; raw non-ASCII bytes and non-ASCII Unicode escapes
are rejected. A leading UTF-8 BOM is rejected by both the native parser and
the advisory TypeScript decoder. Numeric forms such as `5e0` are accepted
when their exact decimal value is a positive integer within `uint32_t`. A
JSON decimal that only becomes integral through JavaScript floating-point
rounding is rejected by the native parser. This is deliberately stricter than
the advisory TypeScript decoder at that edge; such a record never grants
authority.

A standalone C++ driver and Node comparison test exercise the same corpus
against this parser and the advisory TypeScript decoder. Neither is wired to
the package test script while N04 owns shared foundation build/test wiring.

Observed on Linux x64, Node 26.13.0 and pnpm 12.18.0:

- `c++ -std=c++17 -Wall -Wextra -Werror -pedantic` compiled the pure parser
  with its standalone driver.
- The standalone comparison plus the existing TypeScript codec tests passed
  5/5 tests; the comparison contains 30 accepted/rejected records and checks
  the returned native values for accepted records. The additional case checks
  the intentional JavaScript rounding difference.
- Ordered workspace build, typecheck and tests passed: protocol 53, hub 304,
  agentd 359 and CLI 416 (1,132 total).

Independent QA found the BOM mismatch and observed an `ipc.hello` timeout in
one earlier full CLI test run (415/416). The isolated timeout test passed, and
the final ordered run passed 416/416; neither later pass explains that earlier
timeout. The BOM mismatch was corrected before the final run.

No local native crash or sanitizer diagnostic was run. No macOS/Windows
compiler or runtime result is claimed for this slice. The retained profile
read, two-worker admission, deadline/cancellation ownership, image
verification, package export, native launch and vendor tests are still open.
