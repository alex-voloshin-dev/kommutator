import { createRequire } from 'node:module';
import { createPlatformServices, type NativeProfiles } from './profiles-core.js';
export type { PlatformServices, VerifiedProfile, Scope, Descriptor, Revision, RecordKey, ReadResult,
  WriteResult, LeasePurpose, OpaqueLease, LeaseResult, OpenProfileOptions, OpenProfileResult,
  InitializationObservation } from './profiles-core.js';

if (process.versions.node !== '26.13.0') throw new Error('Native foundation requires Node 26.13.0');
const require = createRequire(import.meta.url);
const loaded: unknown = require('./foundation.node');
function hasProfiles(value: unknown): value is { profiles: NativeProfiles } {
  return typeof value === 'object' && value !== null && 'profiles' in value &&
    typeof value.profiles === 'object' && value.profiles !== null && 'openDirectory' in value.profiles &&
    typeof value.profiles.openDirectory === 'function';
}
// Native method signatures are the stable Node-API boundary in this exact bundled addon.
if (!hasProfiles(loaded)) throw new Error('Native profile binding unavailable');
export const platformServices = createPlatformServices(loaded.profiles);
