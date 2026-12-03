# Native Windows primitive experiment

**Unexecuted until independent security review.** This is an isolated feasibility probe,
not a daemon, native addon, installer or platform support announcement. It uses Windows
PowerShell 5.1 and its .NET Framework compiler for the experiment; end-user Kommutator
installation is still designed to ship prebuilt code and require no compiler.

The wrapper creates a fresh GUID directory beneath the current Windows user's
`LOCALAPPDATA/Kommutator-Probes`, with a protected current-user/SYSTEM DACL. It compiles
the reviewed C# source there and runs it. Only after a zero exit status and validation
that the directory contains exactly its two expected ordinary files does it delete
those files and the empty run directory. A nonzero status or unexpected entry preserves
all artifacts; an I/O failure during deletion may leave a partially cleaned directory. It never recursively deletes a directory or touches Kommutator
state. It rejects reparse parents at preparation time; this is not containment against
a hostile same-account actor racing path replacement.

## Expected cases

1. `GetProcessTimes` returns stable exact creation FILETIME for a held process handle.
   A second handle with no query rights fails with access denied; denial is unknown,
   not proof of process exit. A held child handle remains identity-stable after exit.
2. A child acquires an exclusive, nonblocking `LockFileEx` lease. An independent child
   must receive lock violation. The controller terminates its own holder, then another
   child can acquire the same file, verified by volume/file index. No unlink happens
   between contention and recovery. Up to ten bounded recovery attempts allow delayed
   OS release; exhaustion is a failure, not permission to replace the file.
3. A native overlapped named pipe requests `FILE_FLAG_FIRST_PIPE_INSTANCE`, an explicit
   protected current-user/SYSTEM DACL and `PIPE_REJECT_REMOTE_CLIENTS`. Another FIRST
   creation fails while a normal additional instance succeeds. A separate native child
   connects; `GetNamedPipeClientProcessId` must match its independently held Process ID.
   The server DACL is read back and checked for exactly those two allowed principals.

The pipe DACL gives those two principals full access for this controlled experiment.
It does not qualify final client-right minimization, cross-account denial or a hostile
same-account threat model. The remote-rejection flag is requested, but no remote-machine
connection is attempted. A flag accepted by CreateNamedPipe is not a remote-denial test.
The one-byte fixture exchange is not proof of application delivery or read receipts.

## Reviewed execution procedure

After independent source/security review, copy this directory to a private native Windows
location. Do not execute through a modified global PowerShell execution policy. Use a
trusted PowerShell host with its existing policy; an organizational denial remains a
reported prerequisite. From native Windows PowerShell:

```powershell
& 'C:\path-to-reviewed-copy\run.ps1'
```

The controller has a 45-second process watchdog and children have 20-second watchdogs;
individual pipe/child waits are bounded. Use an outer operator deadline of 90 seconds
for compilation/startup as well. Kernel stalls or a stopped process may exceed userspace
timers; a timeout is not a successful cleanup or liveness result. Cleanup targets only
Process objects created by this invocation, never an enumerated PID or process name.

Capture stdout JSON, exit status, source hashes, exact Windows/.NET versions and bounded
stderr. Reports contain fixed categories/booleans, not usernames, SIDs, paths, command
lines or credentials. Failure preserves its phase; do not call a later success an
explanation of the first failure. If cleanup reports failure, retain the GUID directory
for inspection and never perform a recursive wildcard cleanup.

No services, job policy, registry settings, global PATH, app configuration, production
sockets or hub connections are changed. Native GUI app-close survival, PID reuse,
cross-user/RDP, remote denial, crash durability and two simultaneous real desktop clients
remain separate qualification gates.

Primary API sources: [LockFileEx](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-lockfileex),
[CreateNamedPipeW](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-createnamedpipew),
[GetProcessTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes),
[GetNamedPipeClientProcessId](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientprocessid).
