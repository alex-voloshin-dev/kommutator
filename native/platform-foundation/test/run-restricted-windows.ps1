$ErrorActionPreference = 'Stop'
# Test-only: source token is queried, never adjusted. No privilege is enabled.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class RestrictedNativeTests {
  [StructLayout(LayoutKind.Sequential)] struct Privilege { public long Luid; public uint Attributes; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Startup {
    public int Size; public string Reserved, Desktop, Title;
    public uint X,Y,XSize,YSize,XChars,YChars,Fill,Flags;
    public ushort Show, ReservedSize; public IntPtr ReservedData, Input, Output, Error;
  }
  [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr Process, Thread; public uint Pid, Tid; }
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
    public long ProcessTime, JobTime; public uint Flags;
    public UIntPtr MinWorking, MaxWorking; public uint ActiveLimit;
    public UIntPtr Affinity; public uint Priority, Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] struct IoCounters { public ulong A,B,C,D,E,F; }
  [StructLayout(LayoutKind.Sequential)] struct Limits {
    public BasicLimits Basic; public IoCounters Io;
    public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
  }
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool LookupPrivilegeValue(string system,string name,out long luid);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int kind,IntPtr data,uint length,out uint needed);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool CreateRestrictedToken(IntPtr token,uint flags,uint disable,IntPtr sids,uint delete,ref Privilege privilege,uint restrict,IntPtr restrictions,out IntPtr copy);
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessWithTokenW(IntPtr token,uint logon,string app,StringBuilder command,uint flags,IntPtr environment,string cwd,ref Startup startup,out ProcessInfo info);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security,string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref Limits limits,uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll", SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
  static void Check(bool ok,string phase) { if(!ok) throw new InvalidOperationException(phase+": win32="+Marshal.GetLastWin32Error()); }
  static string Debug(IntPtr token,long luid) {
    uint size; GetTokenInformation(token,3,IntPtr.Zero,0,out size);
    if(size < 4 || size > 65536) throw new InvalidOperationException("token-size");
    IntPtr data=Marshal.AllocHGlobal((int)size);
    try {
      Check(GetTokenInformation(token,3,data,size,out size),"token-read");
      int count=Marshal.ReadInt32(data);
      if(count < 0 || count > (size-4)/12) throw new InvalidOperationException("token-count");
      for(int i=0;i<count;i++) if(Marshal.ReadInt64(data,4+i*12)==luid) return "attributes-0x"+Marshal.ReadInt32(data,12+i*12).ToString("X8");
      return "absent";
    } finally { Marshal.FreeHGlobal(data); }
  }
  static string Quote(string value) {
    if(value.IndexOf('"')>=0 || value.EndsWith("\\")) throw new InvalidOperationException("invalid-test-path");
    return "\""+value+"\"";
  }
  public static int Run(string node,string bootstrap,string log,string cwd) {
    IntPtr source=IntPtr.Zero,copy=IntPtr.Zero,job=IntPtr.Zero;
    ProcessInfo child=new ProcessInfo(); bool assigned=false; Exception primary=null;
    try {
      Check(OpenProcessToken(GetCurrentProcess(),11,out source),"source-token");
      long luid; Check(LookupPrivilegeValue(null,"SeDebugPrivilege",out luid),"debug-luid");
      string before=Debug(source,luid);
      var privilege=new Privilege { Luid=luid, Attributes=0 };
      Check(CreateRestrictedToken(source,0,0,IntPtr.Zero,1,ref privilege,0,IntPtr.Zero,out copy),"restricted-copy");
      if(Debug(copy,luid)!="absent" || Debug(source,luid)!=before) throw new InvalidOperationException("token-isolation-failed");
      Console.WriteLine("Test token: SeDebug removed from copy; source="+before+" unchanged. Not a standard-user qualification.");
      job=CreateJobObject(IntPtr.Zero,null); Check(job!=IntPtr.Zero,"job-create");
      var limits=new Limits(); limits.Basic.Flags=0x2000;
      Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(Limits))),"job-kill-on-close");
      var startup=new Startup { Size=Marshal.SizeOf(typeof(Startup)) };
      string command=Quote(node)+" "+Quote(bootstrap)+" "+Quote(log);
      if(command.Length>=1024) throw new InvalidOperationException("test-command-too-long");
      Check(CreateProcessWithTokenW(copy,0,node,new StringBuilder(command),4,IntPtr.Zero,cwd,ref startup,out child),"restricted-spawn");
      Check(AssignProcessToJobObject(job,child.Process),"job-assign"); assigned=true;
      Check(ResumeThread(child.Thread)!=UInt32.MaxValue,"resume");
      if(WaitForSingleObject(child.Process,90000)!=0) throw new InvalidOperationException("test-wait-failed-or-timeout");
      uint code; Check(GetExitCodeProcess(child.Process,out code),"test-exit");
      if(Debug(source,luid)!=before || Debug(copy,luid)!="absent") throw new InvalidOperationException("token-postcheck-failed");
      return checked((int)code);
    } catch(Exception error) { primary=error; throw; } finally {
      bool cleanup=true;
      if(child.Process!=IntPtr.Zero && !assigned) cleanup &= TerminateProcess(child.Process,125);
      if(job!=IntPtr.Zero) cleanup &= CloseHandle(job);
      if(child.Thread!=IntPtr.Zero) cleanup &= CloseHandle(child.Thread);
      if(child.Process!=IntPtr.Zero) cleanup &= CloseHandle(child.Process);
      if(copy!=IntPtr.Zero) cleanup &= CloseHandle(copy);
      if(source!=IntPtr.Zero) cleanup &= CloseHandle(source);
      if(!cleanup) {
        var error=new InvalidOperationException("test-native-cleanup-failed");
        if(primary!=null) throw new AggregateException(primary,error);
        throw error;
      }
    }
  }
}
'@
$node = @(Get-Command node -CommandType Application)[0].Source
if ((& $node -p 'process.versions.node') -ne '26.13.0') { throw 'Unexpected Node runtime' }
$bootstrap = Join-Path $PSScriptRoot 'restricted-runner.mjs'
$log = Join-Path ([IO.Path]::GetTempPath()) ('kom-native-restricted-'+[Guid]::NewGuid()+'.log')
$code = 1
try {
  $code = [RestrictedNativeTests]::Run($node,$bootstrap,$log,(Get-Location).Path)
} finally {
  if ([IO.File]::Exists($log)) {
    if (([IO.FileInfo]$log).Length -gt 1048576) { throw 'Unexpected test log size' }
    [Console]::Write([IO.File]::ReadAllText($log))
    [IO.File]::Delete($log)
  }
}
exit $code
