// Synthetic process fixture only: leave the diagnostic slot truncated until the real hook deadline.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
const home = process.env.KOM_HOME;
const invocation = process.argv.slice(2).join(' ');
const allowed = home && (
  (basename(home).startsWith('kom-hook-ipc-') && invocation === 'hook Stop --vendor codex') ||
  (basename(home).startsWith('kom-hook-failure-process-') && invocation === 'hook UserPromptSubmit --vendor codex')
);
if (!allowed || dirname(home) !== tmpdir()) throw new Error('fixture home required');
const original = fs.promises.open;
fs.promises.open = async function(path, flags, ...args) {
  const file = await original.call(this, path, flags, ...args);
  if (typeof path === 'string' && dirname(path) === join(home, 'hook-observations') && /^\d+\.json$/.test(basename(path)) && typeof flags === 'number' && (flags & fs.constants.O_TRUNC)) {
    file.writeFile = async () => {
      process.stderr.write('[fixture-observation-write-stalled]\n');
      await new Promise(() => {});
    };
  }
  return file;
};
syncBuiltinESMExports();
