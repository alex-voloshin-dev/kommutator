import { createRequire } from 'node:module';

// Experimental standalone primitives. The production daemon does not import this package.
if (process.versions.node !== '26.13.0') throw new Error('Native foundation requires Node 26.13.0');
const require = createRequire(import.meta.url);
const native = require('./dist/foundation.node');
export const openProcess = native.openProcess;
export const acquireLease = native.acquireLease;
