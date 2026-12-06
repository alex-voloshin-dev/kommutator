import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { platformServices } from '../dist/profiles.js';
import { nativeProfileFor } from '../dist/profile-access.js';

const opened = platformServices.profile.openVerified({ directory: process.argv[2], mode: 'existing' });
assert.ok('profile' in opened, opened.kind);
const native = createRequire(import.meta.url)('../dist/foundation.node').runtimeRead;
const admission = native.readSelection(nativeProfileFor(opened.profile), process.hrtime.bigint() + 100_000_000n);
assert.deepEqual(await admission.promise, { kind: 'missing' });
opened.profile.close();
