param()
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:OS -ne 'Windows_NT') { throw 'This probe requires native Windows.' }

# A fresh, private directory is the only writable/cleanup scope. Never reuse a run.
$run = [Guid]::NewGuid().ToString('N')
$base = Join-Path $env:LOCALAPPDATA 'Kommutator-Probes'
$root = Join-Path $base ('native-platform-' + $run)
$exe = Join-Path $root 'Probe.exe'
$lease = Join-Path $root 'lease.lock'
$code = 1
$created = $false
try {
  $cursor = [IO.DirectoryInfo]$base
  while ($null -ne $cursor) {
    if ($cursor.Exists -and (($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
      throw 'Reparse parent rejected.'
    }
    $cursor = $cursor.Parent
  }
  [IO.Directory]::CreateDirectory($base) | Out-Null
  if ([IO.Directory]::Exists($root) -or [IO.File]::Exists($root)) { throw 'Run already exists.' }
  $acl = New-Object Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
  $acl.SetOwner($sid)
  foreach ($principal in @($sid, [Security.Principal.SecurityIdentifier]'S-1-5-18')) {
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($principal, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
  }
  [IO.Directory]::CreateDirectory($root, $acl) | Out-Null
  $created = $true
  Add-Type -Path (Join-Path $PSScriptRoot 'NativeProbe.cs') -OutputAssembly $exe -OutputType ConsoleApplication -ErrorAction Stop
  & $exe run $run
  $code = $LASTEXITCODE
} catch {
  $code = 1
  # No paths, SIDs, command lines, environment or exception messages in the report.
  [Console]::Error.WriteLine('{"probe":"native-platform","phase":"wrapper","passed":false}')
} finally {
  # Preserve all artifacts on compilation, probe, deadline or child-cleanup failure.
  if ($created -and $code -eq 0) {
    try {
      if (((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw 'Cleanup reparse rejected.'
      }
      # Validate the entire flat directory before deleting anything. Unexpected entries
      # retain all artifacts, including both known files, for inspection.
      $entries = @(Get-ChildItem -LiteralPath $root -Force)
      if ($entries.Count -ne 2) { throw 'Unexpected cleanup entries.' }
      foreach ($entry in $entries) {
        if ($entry.Name -cnotin @('Probe.exe', 'lease.lock') -or
            ($entry.Attributes -band ([IO.FileAttributes]::Directory -bor [IO.FileAttributes]::ReparsePoint)) -ne 0) {
          throw 'Unexpected cleanup entry.'
        }
      }
      # No recursive deletion. An I/O failure may leave a partially cleaned directory.
      foreach ($file in @($lease, $exe)) {
        if ([IO.File]::Exists($file)) { [IO.File]::Delete($file) }
      }
      [IO.Directory]::Delete($root, $false)
    } catch {
      [Console]::Error.WriteLine('{"probe":"native-platform","phase":"cleanup","passed":false}')
      $code = 1
    }
  }
}
exit $code
