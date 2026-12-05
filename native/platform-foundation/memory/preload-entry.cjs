// Loaded only by the opt-in diagnostic runner, once in each Node process.
'use strict';
const { readPreloadConfig, restorePreload } = require('./preload-runtime.cjs');
const path = process.env.KOM_MEMORY_PRELOAD_CONFIG;
if (!path) throw new Error('Missing diagnostic preload config');
restorePreload(process.env, readPreloadConfig(path));
