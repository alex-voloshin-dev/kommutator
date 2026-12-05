import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { restorePreload, selectPreloadEnvironment } from './preload-runtime.cjs';
import { execute, requireSuccess } from './control.mjs';

test('preloader restores only the verified runtime and preserves report policy', () => {
  const config = { runtime: '/verified/runtime.dylib', sha256: 'a'.repeat(64) };
  const env = { ASAN_OPTIONS: 'halt_on_error=1:log_path="/stage/report"' };
  let seen;
  restorePreload(env, config, 'darwin', (...args) => { seen = args; });
  assert.deepEqual(seen, [config.runtime, config.sha256]);
  assert.equal(env.DYLD_INSERT_LIBRARIES, config.runtime);
  assert.equal(env.ASAN_OPTIONS, 'halt_on_error=1:log_path="/stage/report"');
  restorePreload(env, config, 'darwin', () => {});
  assert.throws(() => restorePreload({ DYLD_INSERT_LIBRARIES: '/other' }, config, 'darwin', () => {}));
  assert.throws(() => restorePreload({}, config, 'linux', () => assert.fail('must not verify')));
  assert.throws(() => restorePreload({}, config, 'win32', () => assert.fail('must not verify')));
  const unchanged = {};
  assert.throws(() => restorePreload(unchanged, config, 'darwin', () => { throw Error('hash mismatch'); }));
  assert.deepEqual(unchanged, {});
  assert.throws(() => restorePreload({}, { ...config, extra: 1 }, 'darwin', () => {}));
});
test('diagnostic options refuse conflicts and malformed module locations', () => {
  const url = pathToFileURL(join(tmpdir(), 'preload-entry.cjs')).href;
  const path = join(tmpdir(), 'config');
  for (const env of [{ NODE_OPTIONS: '' }, { NODE_OPTIONS: '--inspect' }, { KOM_MEMORY_PRELOAD_CONFIG: path }]) {
    assert.throws(() => selectPreloadEnvironment(env, url, path));
  }
  for (const invalid of ['https://example.test/a', `${url}#fragment`, `${url}?query`, `${url} --eval=x`, `${url}%00`, `${url}%22`, `${url}%0A`, `${url}%5C`]) {
    assert.throws(() => selectPreloadEnvironment({}, invalid, path));
  }
});
test('actual NODE_OPTIONS require propagates through fork, fresh spawnSync and Node test worker', t => {
  const root = mkdtempSync(join(tmpdir(), 'preload-propagation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const loader = join(root, 'loader with spaces.cjs'); const child = join(root, 'child.mjs');
  const runner = join(root, 'runner.mjs'); const worker = join(root, 'worker.test.mjs');
  // No synthetic dylib: a PID marker proves the import ran in each actual child.
  writeFileSync(loader, 'process.env.KOM_TEST_PRELOAD_PID=String(process.pid);');
  const assertion = 'if(process.env.KOM_TEST_PRELOAD_PID!==String(process.pid))throw Error("preload missing");';
  writeFileSync(child, assertion + 'process.send("ready");');
  writeFileSync(worker, `import test from 'node:test';test('worker import',()=>{${assertion}});`);
  writeFileSync(runner, `import{fork,spawnSync}from'node:child_process';${assertion}
    const c=fork(process.argv[2],[],{stdio:['ignore','ignore','pipe','ipc']});
    let ready=false;c.on('message',m=>{ready=m==='ready'});
    await new Promise((resolve,reject)=>{c.on('error',reject);c.on('close',s=>s===0&&ready?resolve():reject(Error('fork failed')))});
    for(const args of [['-e',${JSON.stringify(assertion)}],['--test',process.argv[3]]]){
      const r=spawnSync(process.execPath,args,{encoding:'utf8',timeout:5000,maxBuffer:65536});
      if(r.error||r.status!==0||r.signal)throw Error('spawn import failed:'+r.stderr);
    }`);
  const inherited = { ...process.env }; delete inherited.NODE_OPTIONS; delete inherited.KOM_MEMORY_PRELOAD_CONFIG; delete inherited.NODE_TEST_CONTEXT;
  const env = selectPreloadEnvironment(inherited, pathToFileURL(loader).href, join(root, 'unused-config'));
  requireSuccess(execute(process.execPath, [runner, child, worker], { env, timeout: 10000 }));
});
test('real entry refuses unsupported platform or missing configuration before workload', () => {
  const env = { ...process.env }; delete env.KOM_MEMORY_PRELOAD_CONFIG;
  const entry = fileURLToPath(new URL('./preload-entry.cjs', import.meta.url));
  const result = execute(process.execPath, ['--require', entry, '-e', 'console.log("UNREACHED")'], { env });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout.includes('UNREACHED'), false);
});

test('CJS preload executes in both test coordinator and isolated worker, unlike ESM import', t => {
  const root = mkdtempSync(join(tmpdir(), 'preload-phases-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cjs = join(root, 'phase with spaces.cjs'); const esm = join(root, 'phase.mjs');
  const worker = join(root, 'phase.test.mjs');
  const marker = 'console.error(JSON.stringify({phase:"preload",pid:process.pid,ppid:process.ppid,context:process.env.NODE_TEST_CONTEXT??null}));';
  writeFileSync(cjs, marker); writeFileSync(esm, marker);
  writeFileSync(worker, 'import test from "node:test";test("empty phase control",()=>{});');
  const inherited = { ...process.env }; delete inherited.NODE_OPTIONS; delete inherited.KOM_MEMORY_PRELOAD_CONFIG; delete inherited.NODE_TEST_CONTEXT;
  const base = { encoding: 'utf8', timeout: 5000, maxBuffer: 65536 };
  for (const [kind, env] of [
    ['require', selectPreloadEnvironment(inherited, pathToFileURL(cjs).href, join(root, 'unused'))],
    ['import', { ...inherited, NODE_OPTIONS: `--import=${pathToFileURL(esm).href}` }],
  ]) {
    const r = spawnSync(process.execPath, ['--test', worker], { ...base, env });
    assert.equal(r.error, undefined); assert.equal(r.signal, null); assert.equal(r.status, 0, r.stderr);
    const records = (r.stdout + '\n' + r.stderr).split('\n').filter(line => line.startsWith('{"phase":')).map(JSON.parse);
    const coordinator = records.filter(row => row.pid === r.pid && row.context === null);
    const children = records.filter(row => row.ppid === r.pid && row.context === 'child-v8');
    assert.equal(coordinator.length, kind === 'require' ? 1 : 0);
    assert.equal(children.length, 1);
    assert.notEqual(children[0].pid, r.pid);
  }
});
