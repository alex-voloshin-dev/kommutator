import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Read-only CI evidence for the exact generated-file checker; never regenerate or repair
// version content here. Digests/EOL counts distinguish checkout conversion from real drift.
const path = 'packages/protocol/src/release.ts';
const raw = readFileSync(path);
const tracked = execFileSync('git', ['show', `HEAD:${path}`], { maxBuffer: 65536 });
const normalized = Buffer.from(raw.toString('utf8').replace(/\r\n/g, '\n'));
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const generated = Buffer.from(`// Generated from root package.json by pnpm version:sync.\nexport const RELEASE_VERSION = ${JSON.stringify(version)};\n`);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
let autocrlf = 'unset';
try { autocrlf = execFileSync('git', ['config', '--get', 'core.autocrlf'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
console.log(JSON.stringify({
  platform: process.platform, autocrlf, rawBytes: raw.length, trackedBytes: tracked.length,
  crlfCount: raw.toString('utf8').split('\r\n').length - 1,
  rawSha256: digest(raw), trackedSha256: digest(tracked), normalizedSha256: digest(normalized),
  rawEqualsTracked: raw.equals(tracked), normalizedEqualsTracked: normalized.equals(tracked),
  trackedEqualsGenerated: tracked.equals(generated),
}));
