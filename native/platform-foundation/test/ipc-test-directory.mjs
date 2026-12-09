import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';

const privateDirectoryAcl = [
  "$ErrorActionPreference='Stop'",
  '$path=$env:KOM_IPC_TEST_DIRECTORY',
  '$acl=New-Object Security.AccessControl.DirectorySecurity',
  '$acl.SetAccessRuleProtection($true,$false)',
  '$user=[Security.Principal.WindowsIdentity]::GetCurrent().User',
  '$acl.SetOwner($user)',
  "foreach($sid in @($user,[Security.Principal.SecurityIdentifier]'S-1-5-18')) {",
  "  $rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')",
  '  $acl.AddAccessRule($rule)',
  '}',
  '([IO.DirectoryInfo]$path).SetAccessControl($acl)',
].join('\n');

export function makePrivateTestDirectory(prefix) {
  const directory = mkdtempSync(prefix);
  try {
    if (process.platform === 'win32') {
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', privateDirectoryAcl], {
        env: { ...process.env, KOM_IPC_TEST_DIRECTORY: directory }, encoding: 'utf8', timeout: 10_000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
    } else {
      chmodSync(directory, 0o700);
    }
    return directory;
  } catch (error) {
    try {
      rmSync(directory, { recursive: true, force: true });
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Private test directory setup and cleanup both failed');
    }
    throw error;
  }
}
