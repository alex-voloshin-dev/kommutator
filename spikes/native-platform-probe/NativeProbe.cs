using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

// Disposable API experiment, not the production addon or a daemon implementation.
public static class NativeProbe {
  const uint Query = 0x1000, Synchronize = 0x100000;
  static readonly List<Process> Children = new List<Process>();
  static string Stage = "startup";
  static bool CleanupFailed;
  static string RunId, Root;

  [StructLayout(LayoutKind.Sequential)] struct FileTime { public uint Low, High; }
  [StructLayout(LayoutKind.Sequential)] struct Overlapped {
    public IntPtr Internal, InternalHigh; public uint Offset, OffsetHigh; public IntPtr Event;
  }
  [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes {
    public int Length; public IntPtr Descriptor; [MarshalAs(UnmanagedType.Bool)] public bool Inherit;
  }
  [StructLayout(LayoutKind.Sequential)] struct FileInfo {
    public uint Attributes; public FileTime Creation, Access, Write; public uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
  }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetProcessTimes(IntPtr process, out FileTime creation, out FileTime exit, out FileTime kernel, out FileTime user);
  [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool LockFileEx(SafeFileHandle file, uint flags, uint reserved, uint low, uint high, ref Overlapped overlap);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetFileInformationByHandle(SafeFileHandle file, out FileInfo info);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string value, uint revision, out IntPtr descriptor, out uint size);
  [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr value);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafePipeHandle CreateNamedPipe(string name, uint openMode, uint pipeMode, uint instances, uint outBuffer, uint inBuffer, uint timeout, ref SecurityAttributes security);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe, out uint pid);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetKernelObjectSecurity(SafePipeHandle handle, uint information, byte[] descriptor, uint length, out uint needed);

  static void Require(bool ok) { if (!ok) throw new InvalidOperationException("probe assertion"); }
  static ulong Birth(IntPtr process) {
    FileTime c, e, k, u;
    Require(GetProcessTimes(process, out c, out e, out k, out u));
    return ((ulong)c.High << 32) | c.Low;
  }
  static string FileIdentity(FileStream stream) {
    FileInfo info; Require(GetFileInformationByHandle(stream.SafeFileHandle, out info));
    return info.Volume.ToString(CultureInfo.InvariantCulture) + ":" + info.IndexHigh.ToString(CultureInfo.InvariantCulture) + ":" + info.IndexLow.ToString(CultureInfo.InvariantCulture);
  }
  static FileStream OpenLease() { return new FileStream(Path.Combine(Root, "lease.lock"), FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite); }
  static int TryLock(FileStream file) {
    Overlapped o = new Overlapped();
    if (LockFileEx(file.SafeFileHandle, 3, 0, 1, 0, ref o)) return 0;
    return Marshal.GetLastWin32Error();
  }
  static Process StartChild(string role) {
    Require(role == "hold" || role == "try" || role == "pipe-client");
    ProcessStartInfo info = new ProcessStartInfo(System.Reflection.Assembly.GetExecutingAssembly().Location, role + " " + RunId);
    info.UseShellExecute = false; info.CreateNoWindow = true;
    info.RedirectStandardInput = true; info.RedirectStandardOutput = true; info.RedirectStandardError = true;
    Process child = Process.Start(info); Require(child != null);
    lock (Children) { Children.Add(child); }
    return child;
  }
  static string Line(Process child) {
    Task<string> line = child.StandardOutput.ReadLineAsync();
    Require(line.Wait(5000)); string value = line.Result;
    Require(value != null && value.Length <= 80); return value;
  }
  static int Exit(Process child) { Require(child.WaitForExit(5000)); return child.ExitCode; }
  static void StopChildren() {
    lock (Children) {
      foreach (Process child in Children) {
        try { if (!child.HasExited) child.Kill(); if (!child.WaitForExit(1000)) CleanupFailed = true; }
        catch { CleanupFailed = true; }
        child.Dispose();
      }
      Children.Clear();
    }
  }
  static string PipeName() { return "kommutator-native-probe-" + RunId; }
  static SafePipeHandle PipeHandle(bool first, out int error) {
    string sid = WindowsIdentity.GetCurrent().User.Value;
    IntPtr descriptor; uint size;
    Require(ConvertStringSecurityDescriptorToSecurityDescriptor("D:P(A;;GA;;;SY)(A;;GA;;;" + sid + ")", 1, out descriptor, out size));
    try {
      SecurityAttributes sa = new SecurityAttributes(); sa.Length = Marshal.SizeOf(typeof(SecurityAttributes)); sa.Descriptor = descriptor; sa.Inherit = false;
      // Overlapped byte pipe, four possible instances, explicit remote rejection.
      SafePipeHandle handle = CreateNamedPipe(@"\\.\pipe\" + PipeName(), 3U | 0x40000000U | (first ? 0x80000U : 0U), 8, 4, 1024, 1024, 0, ref sa);
      error = handle.IsInvalid ? Marshal.GetLastWin32Error() : 0;
      return handle;
    } finally { LocalFree(descriptor); }
  }
  static bool ExactPrivateAcl(SafePipeHandle handle) {
    uint needed; GetKernelObjectSecurity(handle, 4, null, 0, out needed);
    Require(needed > 0 && needed <= 4096);
    byte[] bytes = new byte[needed]; Require(GetKernelObjectSecurity(handle, 4, bytes, needed, out needed));
    RawSecurityDescriptor sd = new RawSecurityDescriptor(bytes, 0);
    if ((sd.ControlFlags & ControlFlags.DiscretionaryAclProtected) == 0 || sd.DiscretionaryAcl == null || sd.DiscretionaryAcl.Count != 2) return false;
    HashSet<string> expected = new HashSet<string>(); expected.Add(WindowsIdentity.GetCurrent().User.Value); expected.Add("S-1-5-18");
    foreach (GenericAce ace in sd.DiscretionaryAcl) {
      CommonAce entry = ace as CommonAce;
      if (entry == null || entry.AceQualifier != AceQualifier.AccessAllowed || !expected.Remove(entry.SecurityIdentifier.Value)) return false;
    }
    return expected.Count == 0;
  }
  static int Child(string role) {
    if (role == "hold" || role == "try") {
      using (FileStream file = OpenLease()) {
        int error = TryLock(file);
        if (role == "try") { Console.WriteLine(error == 0 ? "ACQUIRED" : "BUSY:" + error.ToString(CultureInfo.InvariantCulture)); return error == 0 ? 0 : 3; }
        Require(error == 0); Console.WriteLine("READY");
        // EOF if the controller dies; otherwise a hard child lifetime bound.
        Task<string> input = Task.Factory.StartNew(() => Console.ReadLine()); input.Wait(15000);
        return 0;
      }
    }
    Require(role == "pipe-client");
    using (NamedPipeClientStream client = new NamedPipeClientStream(".", PipeName(), PipeDirection.InOut, PipeOptions.Asynchronous)) {
      client.Connect(3000);
      Require(client.WriteAsync(new byte[] { 75 }, 0, 1).Wait(3000));
      byte[] reply = new byte[1]; Task<int> read = client.ReadAsync(reply, 0, 1); Require(read.Wait(3000) && read.Result == 1 && reply[0] == 79);
      Console.WriteLine("CONNECTED"); return 0;
    }
  }
  static void Run() {
    Stage = "birth";
    IntPtr own = OpenProcess(Query | Synchronize, false, (uint)Process.GetCurrentProcess().Id);
    Require(own != IntPtr.Zero);
    ulong birth;
    try { birth = Birth(own); Require(birth > 0 && birth == Birth(own) && WaitForSingleObject(own, 0) == 258); }
    finally { CloseHandle(own); }
    IntPtr denied = OpenProcess(0, false, (uint)Process.GetCurrentProcess().Id); Require(denied != IntPtr.Zero);
    int deniedCode;
    try { FileTime c, e, k, u; Require(!GetProcessTimes(denied, out c, out e, out k, out u)); deniedCode = Marshal.GetLastWin32Error(); Require(deniedCode == 5); }
    finally { CloseHandle(denied); }

    Stage = "lock";
    string identity;
    using (FileStream file = new FileStream(Path.Combine(Root, "lease.lock"), FileMode.CreateNew, FileAccess.ReadWrite, FileShare.ReadWrite)) { file.WriteByte(0); identity = FileIdentity(file); }
    Process holder = StartChild("hold"); Require(Line(holder) == "READY");
    IntPtr heldProcess = OpenProcess(Query | Synchronize, false, (uint)holder.Id); Require(heldProcess != IntPtr.Zero);
    try {
      ulong holderBirth = Birth(heldProcess); Require(WaitForSingleObject(heldProcess, 0) == 258);
      Process contender = StartChild("try"); Require(contender.Id != holder.Id);
      Require(Line(contender) == "BUSY:33" && Exit(contender) == 3);
      holder.Kill(); Require(holder.WaitForExit(5000));
      Require(WaitForSingleObject(heldProcess, 0) == 0 && Birth(heldProcess) == holderBirth);
      bool acquired = false;
      for (int i = 0; i < 10 && !acquired; i++) {
        Process successor = StartChild("try"); string result = Line(successor); int code = Exit(successor);
        if (result == "ACQUIRED" && code == 0) acquired = true;
        else { Require(result == "BUSY:33" && code == 3); Thread.Sleep(100); }
      }
      Require(acquired);
      using (FileStream file = OpenLease()) { Require(FileIdentity(file) == identity); }
    } finally { CloseHandle(heldProcess); }

    Stage = "pipe";
    int nativeError;
    using (SafePipeHandle first = PipeHandle(true, out nativeError)) {
      Require(!first.IsInvalid && nativeError == 0 && ExactPrivateAcl(first));
      using (SafePipeHandle duplicate = PipeHandle(true, out nativeError)) { Require(duplicate.IsInvalid && nativeError == 5); }
      // A normal extra instance succeeds: the failed FIRST request was not a capacity test.
      using (SafePipeHandle extra = PipeHandle(false, out nativeError)) { Require(!extra.IsInvalid && nativeError == 0); }
      using (NamedPipeServerStream server = new NamedPipeServerStream(PipeDirection.InOut, true, false, first)) {
        IAsyncResult pending = server.BeginWaitForConnection(null, null);
        Process client = StartChild("pipe-client");
        Require(pending.AsyncWaitHandle.WaitOne(5000)); server.EndWaitForConnection(pending); pending.AsyncWaitHandle.Close();
        uint peer; Require(GetNamedPipeClientProcessId(server.SafePipeHandle, out peer) && peer == (uint)client.Id);
        byte[] request = new byte[1]; Task<int> read = server.ReadAsync(request, 0, 1); Require(read.Wait(3000) && read.Result == 1 && request[0] == 75);
        Require(server.WriteAsync(new byte[] { 79 }, 0, 1).Wait(3000));
        Require(Line(client) == "CONNECTED" && Exit(client) == 0);
      }
    }
    Stage = "complete";
  }
  public static int Main(string[] args) {
    Guid id;
    if (args.Length != 2 || !Guid.TryParseExact(args[1], "N", out id)) return 2;
    RunId = id.ToString("N"); Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Kommutator-Probes", "native-platform-" + RunId);
    if (!Directory.Exists(Root) || (File.GetAttributes(Root) & FileAttributes.ReparsePoint) != 0) return 2;
    using (Timer deadline = new Timer(delegate { StopChildren(); Console.Error.WriteLine("{\"probe\":\"native-platform\",\"phase\":\"deadline\",\"passed\":false}"); Environment.Exit(124); }, null, args[0] == "run" ? 45000 : 20000, Timeout.Infinite)) {
      int code = 1;
      try { if (args[0] == "run") { Run(); code = 0; } else code = Child(args[0]); }
      catch { Console.Error.WriteLine("{\"probe\":\"native-platform\",\"phase\":\"" + Stage + "\",\"passed\":false}"); }
      finally { StopChildren(); }
      if (CleanupFailed) { Console.Error.WriteLine("{\"probe\":\"native-platform\",\"phase\":\"child-cleanup\",\"passed\":false}"); return 1; }
      if (code == 0 && args[0] == "run") {
      Console.WriteLine("{\"probe\":\"native-platform\",\"schema\":1,\"passed\":true,\"birth\":{\"stable_exact_filetime\":true,\"held_handle_survives_exit\":true,\"query_denied_is_unknown\":true},\"lock\":{\"independent_contender_denied\":true,\"recovered_after_holder_exit\":true,\"same_file_identity\":true},\"pipe\":{\"first_instance_excludes_second\":true,\"additional_instance_allowed\":true,\"explicit_sid_system_acl\":true,\"peer_pid_matches_child\":true,\"remote_reject_flag_requested\":true,\"remote_attempt\":\"not_tested\"}}");
      }
      return code;
    }
  }
}
