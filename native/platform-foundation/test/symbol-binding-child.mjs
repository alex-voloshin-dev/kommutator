import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlatformServices } from '../dist/profiles-core.js';

const [productionPath, testingPath, order, action] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const addons = {};
for (const name of order.split(',')) addons[name] = require(name === 'production' ? productionPath : testingPath).profiles;
assert.equal('configureTest' in addons.production, false);
const paths = [], profiles = [];
function open(native) {
  const path = mkdtempSync(join(realpathSync(tmpdir()), 'kom-symbol-control-')); paths.push(path);
  const services = createPlatformServices(native);
  const opened = services.profile.openVerified({ directory: path, mode: 'fresh' });
  assert.equal(opened.kind, 'initialized'); profiles.push(opened.profile);
  return { services, profile: opened.profile };
}
try {
  const production = open(addons.production), testing = open(addons.testing);
  const key = { namespace: 'diagnostic', key: 'binding' };
  const write = ({ services, profile }) => services.files.replaceCAS(profile, key, null, new Uint8Array([1]));
  addons.testing.configureTest('prewrite', action);
  console.log("production-write");
  let productionResult;
  try { productionResult = write(production).kind; } catch (error) { productionResult = error.code; }
  console.log("testing-write");
  let testingResult;
  try { testingResult = write(testing).kind; } catch (error) { testingResult = error.code; }
  console.log(JSON.stringify({ order, action, production: productionResult, testing: testingResult }));
} finally {
  for (const profile of profiles.reverse()) profile.close();
  for (const path of paths.reverse()) rmSync(path, { recursive: true, force: true });
}
