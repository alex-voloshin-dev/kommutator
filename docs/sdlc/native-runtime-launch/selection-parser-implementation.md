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
are rejected. Numeric forms such as `5e0` are accepted when their exact
decimal value is a positive integer within `uint32_t`. A JSON decimal that
only becomes integral through JavaScript floating-point rounding is rejected
by the native parser. The native result is therefore deliberately stricter
at that edge than the advisory TypeScript decoder; such a record never grants
authority.

A standalone C++ driver and Node comparison test exercise the same corpus
against this parser and the advisory TypeScript decoder. Neither is wired to
the package test script while N04 owns shared foundation build/test wiring.

Observed on Linux x64, Node 26.13.0 and pnpm 12.18.0:

- `c++ -std=c++17 -Wall -Wextra -Werror -pedantic` compiled the pure parser
  with its standalone driver.
- The standalone comparison plus the existing TypeScript codec tests passed
  4/4 cases; the comparison contains 19 accepted/rejected records.
- Ordered workspace build, typecheck and tests passed: protocol 53, hub 304,
  agentd 359 and CLI 416 (1,132 total).

No local native crash or sanitizer diagnostic was run. No macOS/Windows
compiler or runtime result is claimed for this slice. The retained profile
read, two-worker admission, deadline/cancellation ownership, image
verification, package export, native launch and vendor tests are still open.
