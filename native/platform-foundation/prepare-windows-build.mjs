import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// CI/developer provisioning only. No postinstall and no network access from the runtime.
if (process.platform !== 'win32' || process.arch !== 'x64' || process.versions.node !== '26.13.0') {
  throw new Error('This build preparer requires native Windows x64 Node 26.13.0');
}
const origin = 'https://nodejs.org/dist/v26.13.0/';
async function download(file, maxBytes) {
  const response = await fetch(new URL(file, origin), { redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) throw new Error('Official build-input download failed');
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    size += value.length;
    if (size > maxBytes) { await reader.cancel(); throw new Error('Build-input size limit'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
const checksums = (await download('SHASUMS256.txt', 128_000)).toString('utf8');
const root = mkdtempSync(join(tmpdir(), 'kom-native-build-'));
for (const file of ['node-v26.13.0-headers.tar.gz', 'win-x64/node.lib']) {
  const matches = checksums.split('\n').filter(line => line.slice(66).trim() === file);
  if (matches.length !== 1 || !/^[a-f0-9]{64}  /.test(matches[0])) throw new Error('Missing exact build-input checksum');
  const bytes = await download(file, 64 * 1024 * 1024);
  if (createHash('sha256').update(bytes).digest('hex') !== matches[0].slice(0, 64)) throw new Error('Build-input checksum mismatch');
  writeFileSync(join(root, file.endsWith('node.lib') ? 'node.lib' : 'headers.tar.gz'), bytes, { flag: 'wx' });
}
mkdirSync(join(root, 'headers'));
const extraction = spawnSync('tar.exe', ['-xzf', join(root, 'headers.tar.gz'), '-C', join(root, 'headers')], {
  encoding: 'utf8', timeout: 30_000, maxBuffer: 128_000, shell: false,
});
if (extraction.error || extraction.status !== 0) throw new Error('Verified header extraction failed');
const headers = join(root, 'headers', 'node-v26.13.0', 'include', 'node');
const version = readFileSync(join(headers, 'node_version.h'), 'utf8');
for (const [key, value] of [['MAJOR', 26], ['MINOR', 13], ['PATCH', 0]]) {
  if (!new RegExp(`#define NODE_${key}_VERSION ${value}\\b`).test(version)) throw new Error('Header version mismatch');
}
const env = `KOM_NODE_HEADERS=${headers}\nKOM_NODE_LIBRARY=${join(root, 'node.lib')}\n`;
if (!process.env.GITHUB_ENV) throw new Error('Use this preparer in CI with GITHUB_ENV');
appendFileSync(process.env.GITHUB_ENV, env);
console.log('Verified Node 26.13.0 headers and x64 import library prepared');
