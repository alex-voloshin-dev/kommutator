# N05 selected-runtime codec slice

Status: groundwork only; review requires changes before integration. This slice does not authorize a runtime image, expose `./runtime`, read the private record, or launch a daemon.

## Implemented in this branch

- A private, pure TypeScript decoder accepts at most 4 KiB of UTF-8 JSON, requires the six `selected-runtime-v1` members, rejects duplicate root members, and checks the expected verified profile ID, lowercase digest, positive uint32 versions and UUIDs.
- The decoder returns only a frozen value or a static error code. Its output is **not** launch authority.
- Targeted tests cover accepted records and malformed, mismatched, duplicate, missing, and boundary inputs.

## Serialized N04 dependency

The N04 owner must first provide and review the private retained-authority `read_record_retained` bridge described in `tech-design.md` under “Asynchronous selection and retained-record bridge.” It must preserve N03 envelope, writer-lock, private-tree, owner, ACL, held-parent, revision and profile-generation checks without calling JavaScript. It must own the record bytes and cancellation/deadline storage through actual native completion, including after the public request times out or the profile closes. This bridge is not implemented by the TypeScript decoder and must be integrated only after the N04 foundation changes are stable.

## Next N05 implementation order

1. Implement a bounded **native worker** parser for the exact selection record. It must reject malformed UTF-8/JSON, duplicates, unknown or missing members, noncanonical UUID/digest values, invalid uint32 versions and profile mismatches. Compare its acceptance and rejection with a shared corpus used by the TypeScript decoder. Native parsing is authoritative; a JavaScript callback or synchronous N03 `readPrivate` cannot decide acceptance.
2. Wire retained native record reading with fixed `runtime`/`selected` key and 4-KiB payload bound to the N05 read operation. Reserve the two process-wide/one per-profile read slots and metadata/handle credits before dispatch. Establish the monotonic deadline before admission, with a 100-ms default/maximum and a 1-ms minimum. No waiting queue or synchronous filesystem work on the owning JavaScript thread.
3. On native completion, validate the selection on the worker and queue only a bounded result. The owning event-loop drain checks terminal state, remaining deadline and nonblocking live generation before resolving. Timed-out, cancelled or closed-profile work retains credits until actual cleanup; late completion cannot become success.
4. After the native path and tests pass, expose the private typed `./runtime` facade and include the codec test in the package test script/CI. Do not add the test script change while N04 owns shared build/package wiring. Activation, signed bootstrap and launch remain separate N05 tasks.

## Review and acceptance gates

- Independent correctness/security review and QA of the native parser, bridge, quota/deadline ownership and error mapping; do not infer native safety from the TypeScript tests.
- Ordered build, typecheck and workspace tests, then packaging checks when the package export changes. Keep local native crash/sanitizer diagnostics out of this concurrent work; use the native CI matrix and supported target-host checks when the bridge is ready.
- No merge, release, installation or production cutover from this slice alone.
