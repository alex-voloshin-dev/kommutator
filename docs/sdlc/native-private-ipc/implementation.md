---
type: implementation
feature: native-private-ipc
status: in-progress
review_decision: pending
date: 2026-12-05
---

# N04 implementation candidate

This is a dormant implementation candidate, not production activation or a native
support claim. Base `a45d7f48527a2b1e845827d2be088490f979396a`; isolated branch
`feat/native-private-ipc`. The reviewed design and parent N04 remain the acceptance
contract. No daemon/CLI Linux transport, runtime contract, installation, service,
configuration, plugin or real queue is changed.

## Implemented source

- Private profile WeakMap/token extraction; retained native profile/daemon-lease
  capabilities with image-local identity checks, immutable metadata snapshots,
  atomic invalidation, held-chain lifetime and cleanup-only endpoint validation.
- Dormant `./ipc` typed facade, native argument/receiver validation, bounded
  operation tickets and fixed categories; original public profile API retained.
- Dedicated common reactor and two control workers, partitioned operation credits,
  connection/listener/admission limits, shared native/facade byte accounts,
  immutable deadlines and retained cancellation/cleanup ownership.
- Darwin native sockets/kqueue with principal/PID/birth evidence, socket metadata
  checks and ancillary-descriptor refusal; Windows overlapped pipes/private IOCP,
  protected DACL, exact client rights and retained/recycled first-instance ownership.
- Canonical bounded incremental client/server/confirmation/READY prelude and exact
  process witnesses. There is no session or shared-source authority in that prelude.
- One bounded TSFN wake, per-resource readiness/terminal state, EOF drainage and
  native request/frame-writer fencing. A public owned `uv_async_t` signals async
  cleanup completion on the Node loop without invoking JS during cleanup. Runtime
  ownership extends through late wrapper/credit finalization.
- Whole-frame UTF-8/newline adapter, native/facade copy accounting, queue and JSON
  complexity limits, monotonic outgoing request IDs and bounded preceding-response
  drainage. Serialized-byte limits are not exact V8 heap/RSS limits.
- Build/package/workflow and memory-suite source lists include the production IPC
  translation units. The isolated Windows native fixture is built separately.

The separately compiled Linux fault addon alone includes `KOM_IPC_CONTROL`, an
in-memory transport for common-state/lifetime controls. Its peer is explicitly this
process with its actual Linux self birth; it is not OS peer authentication or a Linux
production transport. Production Linux cannot enable it through an environment
variable. Ordinary Windows/macOS test addons use their actual native backends.

## Observed checks and retained failures

Pinned Node 26.13.0/pnpm 12.18.0 frozen dependency installation and protocol prerequisite
build passed. Native addon build and facade build/typecheck passed on Linux control.
The first integrated compile failed on `-Werror` indentation/unused-code diagnostics;
those were fixed, with no warning suppression.

An early profile bridge run passed 28/29: the foreign-addon control exposed identical
Node-API tags accepting a foreign image before later lease checks. An image-local
cookie fixed that boundary; the same corpus then passed 29/29. No test was weakened.

The first common reactor process corpus passed 10/10, including import/failed-connect/
final-close normal exit, prelude/roundtrip, idle profile/lease invalidation, preceding
bytes before EOF, native writer exclusion/newline validation, production Linux control
isolation, a separate deliberate keep-alive witness and forced worker cleanup.
The expanded aggregate passed 74/74: 14 native process controls (four initialization
failure stages and second-environment refusal included), 31 TypeScript facade/framing
controls and 29 profile controls. These are Linux control observations, not target
qualification. The idle keep-alive child is deliberately terminated and is never
counted as a normal-exit pass.

Scoped TypeScript review one independently reproduced two failures on its original
candidate: a legal 1-MiB frame coalesced with read-ahead exceeded the byte account, and
a timed-out ID could be reused such that an old reply settled a newer request. The
followup preserves bounded carry/held-frame ownership and burns monotonic outgoing
IDs; its isolated 40-control run passed. Two old fixture assumptions about ID 0/reuse
were updated for the explicitly approved private helper contract; their first failed
candidate run remains in the private review evidence. The final integrated standalone run passed 98 tests, with one explicit Windows-only
fixture skip on Linux (99 total). Native build and standalone typecheck passed
immediately before that run. These checks include the 40 updated TS controls.

Private command logs and scoped review evidence are under the parent-maintained
`dec04-native-clients` state directory, outside source. Full ordered workspace and
release gates have not yet run on the frozen integrated candidate.

## Checklist and remaining gates

- [x] Dormant source layers and integration authored; production remains unchanged.
- [x] Linux native/control build and initial facade/profile/process corpus observed.
- [x] Final integrated native build/typecheck/test baseline: 98 pass, 1 Windows-only
  skip, 0 fail on Linux; source frozen for independent review afterward.
- [ ] Independent full correctness/security review and QA, including concurrency,
  failure allocation, borrowed authority and Node/libuv lifetime paths.
- [ ] Ordered workspace build → typecheck → test → release:check at the frozen head.
- [ ] Actual Windows x64/macOS ARM64 SDK compilation and full Node-API-to-OS fixtures.
- [ ] Complete remaining fixture coverage: common 256/64/byte/ring partitions and
  credit recovery; prelude malformed/fragmented/coalesced/silent-peer controls;
  delayed-JS receive/EOF ordering and revocation; target PID replacement/denial;
  Darwin occupied/path-substitution/long-path/foreign-inode/SCM_RIGHTS controls;
  Windows second-account/remote-denial and common retained-first saturation races.
  The Windows standalone fixture covers several backend bounds and races, but it
  does not substitute for common-layer or full Node-API integration controls.
- [ ] Actual IPC fixture execution under target memory diagnostics. Merely linking
  IPC into the old foundation suite is not an N04 memory-coverage claim.

Existing second-account, actual vendor, day-long, physical-subnet and reboot gates
remain open. This candidate is not marked N04 done while required fixtures or target
qualification remain outstanding.
