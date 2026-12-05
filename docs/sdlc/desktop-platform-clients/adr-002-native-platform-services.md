# ADR 002: Narrow prebuilt native platform services

Status: proposed; prior technical review complete. Implementation was authorized on
December 4; native qualification remains pending.

## Context

The current Windows pipe-name placeholder leaves Unix permission, lock and cleanup logic
unchanged. Native Windows requires explicit SID ACLs, remote-pipe rejection, process-handle
birth/liveness and secure file replacement. The macOS whole-second process probe is not
the desired exact ownership contract for new platform qualification.

## Decision

Retain TypeScript business logic and ship a narrow unprivileged C/C++ Node-API addon with
the pinned runtime. It supplies verified profile/file handles, lifetime leases, exact
process identity and private IPC. Windows transport uses native pipe instances; macOS
uses addon-owned Unix sockets with native peer/ownership evidence, without private Node
socket handles. Existing Linux/WSL transport remains a separately qualified adapter.
No client compiler is required.

The addon does not interpret chats, choose replay actions, hold hub credentials, expose
arbitrary execution or operate as a privileged service. Native queues and callbacks are
bounded; public stable Node-API avoids private Node/V8/libuv dependencies. Delivery still
requires exact qualified package/runtime/OS tests, not an ABI portability assumption.

## Alternatives considered

- **Pure Node with path substitution:** smallest code surface, but its public IPC API
  does not supply the reviewed full Windows ACL/peer/process contract. Rejected.
- **Persistent helper/proxy:** isolates native code but changes observed peer PID to the
  helper and introduces delegated authority, another lifecycle and another protocol.
  Rejected for the first milestone.
- **One helper process per probe:** easier packaging separation but adds launch overhead
  and process-evidence races in short hook paths. Rejected.
- **Rewrite daemon in a native language:** broadens scope and risks existing replay/CAS
  behavior without a demonstrated need. Rejected.

## Consequences

The build gains signed platform binaries and native security/memory review obligations.
Windows job membership can prevent a child from outliving its launching app. Detached
flags alone are insufficient: qualify permitted breakaway and actual app-close behavior,
or reject that cell pending an explicit separately reviewed service/installer route.
Never alter the host's job policy or evade it through another process broker. macOS GUI
cleanup behavior likewise requires real app-close evidence, not a spawn assertion.
No same-account hostile-process isolation is promised. Exact macOS birth is incomparable
with retained `ps-utc-v1` records; migration must preserve them and require qualified owner
recovery. See [platform contracts and sources](tech-design.md#4-native-platform-boundary).
