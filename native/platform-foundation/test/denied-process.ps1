$ErrorActionPreference = 'Stop'
# Only this disposable fixture process changes its own process-object DACL.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DeniedProcessFixture {
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl, uint revision, out IntPtr descriptor, out uint size);
  [DllImport("advapi32.dll", SetLastError=true)] public static extern bool SetKernelObjectSecurity(IntPtr handle, uint information, IntPtr descriptor);
  [DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr pointer);
}
'@
$descriptor = [IntPtr]::Zero
$size = [uint32]0
# Explicitly deny fresh query-limited + synchronize opens to everyone, including
# the current account. Existing spawn handles retain their cleanup authority.
if (-not [DeniedProcessFixture]::ConvertStringSecurityDescriptorToSecurityDescriptor('D:P(D;;0x00101000;;;WD)', 1, [ref]$descriptor, [ref]$size)) { throw 'fixture-descriptor-failed' }
try {
  if (-not [DeniedProcessFixture]::SetKernelObjectSecurity([DeniedProcessFixture]::GetCurrentProcess(), 4, $descriptor)) { throw 'fixture-dacl-failed' }
} finally { [void][DeniedProcessFixture]::LocalFree($descriptor) }
$probe = [DeniedProcessFixture]::OpenProcess(0x00101000, $false, $PID)
$errorCode = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
if ($probe -ne [IntPtr]::Zero) { [void][DeniedProcessFixture]::CloseHandle($probe); throw 'fixture-access-not-denied' }
if ($errorCode -ne 5) { throw 'fixture-unexpected-open-error' }
[Console]::WriteLine($PID)
[Console]::Out.Flush()
[void][Console]::ReadLine()
