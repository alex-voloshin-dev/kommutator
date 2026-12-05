$ErrorActionPreference = 'Stop'
# Only this disposable fixture process changes its own process-object DACL.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
public static class DeniedProcessFixture {
  [DllImport("kernel32.dll")] public static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl, uint revision, out IntPtr descriptor, out uint size);
  [DllImport("advapi32.dll", SetLastError=true)] public static extern bool SetKernelObjectSecurity(IntPtr handle, uint information, IntPtr descriptor);
  [DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr pointer);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token, int kind, IntPtr data, uint length, out uint needed);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool LookupPrivilegeValue(string system, string name, out long luid);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetKernelObjectSecurity(IntPtr handle, uint information, byte[] descriptor, uint length, out uint needed);
  public static string Diagnostic() {
    string dacl = "unavailable";
    uint needed;
    GetKernelObjectSecurity(GetCurrentProcess(), 4, null, 0, out needed);
    if (needed > 0 && needed <= 65536) {
      byte[] data = new byte[needed];
      if (GetKernelObjectSecurity(GetCurrentProcess(), 4, data, needed, out needed)) {
        var sd = new RawSecurityDescriptor(data, 0);
        var acl = sd.DiscretionaryAcl;
        var ace = acl != null && acl.Count == 1 ? acl[0] as CommonAce : null;
        bool exact = (sd.ControlFlags & ControlFlags.DiscretionaryAclProtected) != 0 && ace != null &&
          ace.AceQualifier == AceQualifier.AccessDenied && ace.AccessMask == 0x00101000 &&
          ace.SecurityIdentifier.IsWellKnown(WellKnownSidType.WorldSid);
        dacl = exact ? "exact-protected-deny" : "different";
      }
    }
    string debug = "unavailable";
    IntPtr token;
    if (OpenProcessToken(GetCurrentProcess(), 8, out token)) {
      try {
        long target;
        if (LookupPrivilegeValue(null, "SeDebugPrivilege", out target)) {
          GetTokenInformation(token, 3, IntPtr.Zero, 0, out needed);
          if (needed >= 4 && needed <= 65536) {
            IntPtr data = Marshal.AllocHGlobal((int)needed);
            try {
              if (GetTokenInformation(token, 3, data, needed, out needed)) {
                int count = Marshal.ReadInt32(data);
                if (count >= 0 && count <= (needed - 4) / 12) {
                  debug = "absent";
                  for (int i = 0; i < count; i++) {
                    int offset = 4 + i * 12;
                    if (Marshal.ReadInt64(data, offset) == target) {
                      debug = "attributes-0x" + Marshal.ReadInt32(data, offset + 8).ToString("X8");
                    }
                  }
                }
              }
            } finally { Marshal.FreeHGlobal(data); }
          }
        }
      } finally { CloseHandle(token); }
    }
    return "fixture-diagnostic dacl=" + dacl + " debug=" + debug;
  }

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
if ($probe -ne [IntPtr]::Zero) { [void][DeniedProcessFixture]::CloseHandle($probe); [Console]::Error.WriteLine('fixture-open=success; ' + [DeniedProcessFixture]::Diagnostic()); throw 'fixture-access-not-denied' }
if ($errorCode -ne 5) { [Console]::Error.WriteLine('fixture-open-error=' + $errorCode + '; ' + [DeniedProcessFixture]::Diagnostic()); throw 'fixture-unexpected-open-error' }
[Console]::WriteLine($PID)
[Console]::Out.Flush()
[void][Console]::ReadLine()
