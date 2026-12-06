# N05 retained selected-record read slice

Status: dependent source candidate. This branch starts at N04 `20189f7`; it is not a runtime integration, release, installation, or production activation.

## Implemented

- The addon-private `n04::read_record_retained` accepts only the fixed `runtime` / `selected` record and exactly a 4,096-byte payload cap. It uses the retained N04 profile authority, N03 nonblocking writer lease, N03 record envelope/name/private-file checks, and pre/post descriptor and live-profile checks. It returns the N03-observed `missing`, `busy`, or `present` kind, revision, and owned bytes.
- N03's native record reader accepts an optional smaller allocation/read limit and a native cancellation/deadline check. Its existing public callers retain the 1 MiB limit and behavior. An oversized selected record is rejected before a larger buffer is allocated.
- A **test-addon-only** asynchronous method calls the private accessor from a native worker. The production addon exports no retained-read method. The test harness checks live profile state and deadline again on the owning JS thread before resolving.

## Not yet implemented

- This test harness uses Node-API async work, **not** the N05 production two-worker filesystem scheduler. It does not reserve two process-wide/one per-profile operation slots or aggregate metadata/handle credits, and it does not provide a public `readSelection` API, parser integration, launch reread, or late-result drain ownership. Those are required before exposing or activating N05.
- Cancellation is cooperative between native filesystem phases; a blocked OS read may outlive the public deadline. The retained authority and lock live through actual worker completion. The production completion owner must keep its credit and byte reservations until that completion, including after timeout, abort, or profile close.
- The standalone native/TypeScript selection parsers remain in their separate N05 candidate. This slice treats the selected payload as opaque bytes and does not confer launch authority.

## Qualification boundary

The repository's ordered workspace build, typecheck and tests cover the ordinary workspace packages. The native addon build compiles both production and test images. The native profile test file also contains fault-injection, denial and saturation cases, so it is reserved for hosted target qualification under this turn's instruction. A passing build is not a substitute for running the new behavioral test on Windows and macOS target CI.
