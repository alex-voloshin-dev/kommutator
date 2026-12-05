# Native platform foundation — experimental, not integrated

Standalone stable Node-API primitives for native Windows x64 and macOS ARM64 client
work. Production agentd, its Linux transport, schemas and release packaging do not import
this directory. Linux exercises a control implementation only; passing it does not qualify
Windows or macOS. This is not a supported native Kommutator installation yet.

## API and boundary

- `openProcess(pid)` captures a process witness. `snapshot()` returns an opaque exact birth
  string and `alive`, `dead`, `unknown` or `closed`. `close()` is idempotent. Windows holds a
  query/synchronization HANDLE and records exact creation FILETIME; macOS uses
  `proc_pidinfo(PROC_PIDTBSDINFO)` plus boot-session UUID and start seconds/microseconds.
  An unverified witness never adopts a process that appears later. Access denial is unknown,
  not evidence of death. macOS detects a replaced PID by a different exact birth; it does not
  pretend to have Windows-style process handles. No signalling/termination API is exported.
- `acquireLease(privateDirectory)` opens a fixed persistent `daemon.lock` and takes a
  nonblocking exclusive OS lock. A busy/unsafe/unavailable result throws a static error code.
  `close()` releases ownership without unlinking the file. Its diagnostic file identity does
  not authorize any action. Separate process and same-process contenders are both excluded.
- At most 256 process witnesses and 64 leases may remain open per addon image. Explicit
  close restores capacity; finalization is a backup, not the lifecycle protocol. Native
  type tags reject borrowed methods against unrelated objects.

The input must be an existing private directory. POSIX walks descriptors with `openat` and
`O_NOFOLLOW`; ancestors must be owned by root/current user and not group/other-writable
except root-owned sticky ancestors. The final directory and lock must belong to the current
user with no group/other permissions. Windows accepts only absolute local drive paths,
rejects reparse components, retains ancestor handles without delete sharing, and requires
protected current-user/SYSTEM-only DACLs on the final directory and lock. The new lock is
created with that explicit DACL. Regular lock files must have one link. No unlink/recreate
recovery, chmod/ACL repair or fallback socket occurs. Fixed diagnostic codes do not expose
paths or process details.

This is **not** the complete profile/file-security contract. Same-account hostile path
replacement is outside the current trust boundary; Windows ancestor ACL hardening, POSIX
extended ACLs, filesystem identity across reboot, atomic configuration writes, crash
persistence, private IPC/peer authentication and native detached launch remain separate work.
The held lock only excludes participating users of this file: it does not fence legacy
binaries or arbitrary database writers. Birth formats are not comparable with old macOS
`ps-utc-v1` records; any production adoption requires an explicit migration contract.

## Developer build and tests

Use pinned Node 26.13.0. A C++17 compiler and verified matching Node headers are required
on the build machine only. There is no install script and no new npm dependency.

```sh
node native/platform-foundation/build.mjs
node --test native/platform-foundation/test/foundation.test.mjs
```

By default headers come from the runtime's `../include/node`. `KOM_NODE_HEADERS` can name
an explicitly provisioned header directory. Windows additionally needs the x64 MSVC build
environment and `KOM_NODE_LIBRARY` pointing to the matching `node.lib`.
The CI-only preparer fetches these inputs from the official fixed Node release over TLS,
verifies the exact entries in its SHA-256 manifest and checks header version macros. It
changes only the runner's temporary build directory and per-job environment.

The `native-foundation.yml` workflow verifies the actual runner architecture before building
Windows x64, macOS ARM64 and the Linux control. Its retained binaries are experimental CI
artifacts, not signed or published client releases. Tests use private temporary directories
and only their own child processes; Windows fixture ACL setup does not change execution
policy. Real vendor CLI/desktop integration, cross-user denial, native job/app-exit survival,
production runtime update and installed-client acceptance still need independent evidence.

Windows builds also produce `dist/denial-harness.exe`, a test-only console executable.
It shares the addon's unchanged private OS process implementation and tests access denial
against an owned separate fixture process. Only synchronous native operations execute with
a restricted effective thread token; the original thread context is restored and verified
before JSON output. The complete ordinary addon suite still runs. This does not establish
standard-user deployment support, and the executable is not an addon export or runtime
client dependency. Earlier alternate-token launcher failures remain recorded in the QA
report; the replacement does not claim to explain those launch failures.

Primary references:
[GetProcessTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes),
[LockFileEx](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-lockfileex),
[Apple proc info](https://github.com/apple/darwin-xnu/blob/main/bsd/sys/proc_info.h),
[Node-API](https://nodejs.org/api/n-api.html),
[GitHub native runner labels](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
