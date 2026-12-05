$ErrorActionPreference = 'Stop'
# Diagnostic only. This disposable process owns the target DACL and token copies.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ThreadDenialDiagnostic {
  [StructLayout(LayoutKind.Sequential)] struct Privilege { public long Luid; public uint Attributes; }
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
  [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenThreadToken(IntPtr thread,uint access,bool self,out IntPtr token);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool SetThreadToken(IntPtr thread,IntPtr token);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool ImpersonateLoggedOnUser(IntPtr token);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,uint length,out uint needed);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool LookupPrivilegeValue(string system,string name,out long luid);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool CreateRestrictedToken(IntPtr token,uint flags,uint disable,IntPtr sids,uint delete,ref Privilege privilege,uint restrict,IntPtr restrictions,out IntPtr copy);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string sddl,uint revision,out IntPtr descriptor,out uint size);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool SetKernelObjectSecurity(IntPtr handle,uint information,IntPtr descriptor);
  static void Check(bool ok,string phase) { if(!ok) throw new InvalidOperationException(phase+": win32="+Marshal.GetLastWin32Error()); }
  static byte[] Info(IntPtr token,int kind) {
    uint size; GetTokenInformation(token,kind,IntPtr.Zero,0,out size);
    if(size < 4 || size > 65536) throw new InvalidOperationException("invalid-token-size");
    IntPtr data=Marshal.AllocHGlobal((int)size);
    try { Check(GetTokenInformation(token,kind,data,size,out size),"token-read"); byte[] bytes=new byte[size]; Marshal.Copy(data,bytes,0,(int)size); return bytes; }
    finally { Marshal.FreeHGlobal(data); }
  }
  static bool Same(byte[] a,byte[] b) { if(a.Length!=b.Length) return false; for(int i=0;i<a.Length;i++) if(a[i]!=b[i]) return false; return true; }
  static long TokenId(IntPtr token) { return BitConverter.ToInt64(Info(token,10),0); }
  static bool HasDebug(IntPtr token,long luid) {
    byte[] data=Info(token,3); int count=BitConverter.ToInt32(data,0);
    if(count<0 || count>(data.Length-4)/12) throw new InvalidOperationException("invalid-privilege-count");
    for(int i=0;i<count;i++) if(BitConverter.ToInt64(data,4+i*12)==luid) return true;
    return false;
  }
  static IntPtr ThreadToken() {
    IntPtr token;
    if(OpenThreadToken(GetCurrentThread(),12,true,out token)) return token;
    int error=Marshal.GetLastWin32Error();
    if(error==1008) return IntPtr.Zero;
    throw new InvalidOperationException("thread-token: win32="+error);
  }
  static void Restore(IntPtr prior,long priorId) {
    if(!SetThreadToken(IntPtr.Zero,prior)) Environment.FailFast("diagnostic-thread-restore-failed");
    IntPtr actual=IntPtr.Zero;
    try {
      actual=ThreadToken();
      if((prior==IntPtr.Zero)!=(actual==IntPtr.Zero) || (actual!=IntPtr.Zero && TokenId(actual)!=priorId)) Environment.FailFast("diagnostic-thread-restore-mismatch");
    } catch { Environment.FailFast("diagnostic-thread-restore-unverifiable"); }
    finally { if(actual!=IntPtr.Zero && !CloseHandle(actual)) Environment.FailFast("diagnostic-restored-token-close-failed"); }
  }
  public static string Run() {
    IntPtr primary=IntPtr.Zero,prior=IntPtr.Zero,copy=IntPtr.Zero,descriptor=IntPtr.Zero,effective=IntPtr.Zero,probe=IntPtr.Zero;
    bool impersonating=false; long priorId=0; Exception original=null;
    try {
      prior=ThreadToken(); if(prior!=IntPtr.Zero) priorId=TokenId(prior);
      Check(OpenProcessToken(GetCurrentProcess(),11,out primary),"primary-token");
      long primaryId=TokenId(primary); byte[] primaryPrivileges=Info(primary,3);
      long debug; Check(LookupPrivilegeValue(null,"SeDebugPrivilege",out debug),"debug-luid");
      var privilege=new Privilege { Luid=debug };
      Check(CreateRestrictedToken(primary,0,0,IntPtr.Zero,1,ref privilege,0,IntPtr.Zero,out copy),"restricted-copy");
      if(HasDebug(copy,debug)) throw new InvalidOperationException("copy-still-has-debug");
      uint size; Check(ConvertStringSecurityDescriptorToSecurityDescriptor("D:P(D;;0x00101000;;;WD)",1,out descriptor,out size),"target-descriptor");
      Check(SetKernelObjectSecurity(GetCurrentProcess(),4,descriptor),"own-target-dacl");
      Check(ImpersonateLoggedOnUser(copy),"thread-impersonate"); impersonating=true;
      int openError;
      try {
        effective=ThreadToken();
        if(effective==IntPtr.Zero || HasDebug(effective,debug)) throw new InvalidOperationException("effective-debug-not-removed");
        probe=OpenProcess(0x00101000,false,GetCurrentProcessId());
        openError=Marshal.GetLastWin32Error();
        if(probe!=IntPtr.Zero || openError!=5) throw new InvalidOperationException("fresh-open-not-access-denied");
      } finally { Restore(prior,priorId); impersonating=false; }
      if(primaryId!=TokenId(primary) || !Same(primaryPrivileges,Info(primary,3))) throw new InvalidOperationException("primary-token-changed");
      return "PASS diagnostic: effective SeDebug absent; fresh OpenProcess error5; exact prior thread context restored; primary token unchanged. Not addon or standard-user qualification.";
    } catch(Exception error) { original=error; throw; }
    finally {
      if(impersonating) Restore(prior,priorId);
      bool cleanup=true;
      if(probe!=IntPtr.Zero) cleanup &= CloseHandle(probe);
      if(effective!=IntPtr.Zero) cleanup &= CloseHandle(effective);
      if(descriptor!=IntPtr.Zero) cleanup &= LocalFree(descriptor)==IntPtr.Zero;
      if(copy!=IntPtr.Zero) cleanup &= CloseHandle(copy);
      if(prior!=IntPtr.Zero) cleanup &= CloseHandle(prior);
      if(primary!=IntPtr.Zero) cleanup &= CloseHandle(primary);
      if(!cleanup) { var error=new InvalidOperationException("diagnostic-cleanup-failed"); if(original!=null) throw new AggregateException(original,error); throw error; }
    }
  }
}
'@
[Console]::WriteLine([ThreadDenialDiagnostic]::Run())
