const maxSelectionBytes = 4_096;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const fields = ['format', 'profileId', 'digest', 'runtimeContract', 'daemonSchema', 'activationEpoch'];
// Keep an initial BOM visible to JSON.parse, which rejects it as non-JSON.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export type RuntimeSelection = Readonly<{
  format: 'selected-runtime-v1';
  profileId: string;
  digest: string;
  runtimeContract: number;
  daemonSchema: number;
  activationEpoch: string;
}>;

function fail(code: 'invalid-argument' | 'selection-mismatch'): never {
  throw Object.assign(new Error(code), { code });
}
function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}
function isProfileUuid(value: unknown): value is string {
  return isUuid(value) || value === '00000000-0000-0000-0000-000000000000' ||
    value === 'ffffffff-ffff-ffff-ffff-ffffffffffff';
}
function isPositiveUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0xffffffff;
}

// JSON.parse keeps only the last duplicate member. Detect duplicates before a
// selected record can be compared with an authenticated runtime image.
function hasDuplicateRootMember(text: string): boolean {
  const seen = new Set<string>();
  let depth = 0;
  let expectsMember = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '"') {
      const start = index++;
      while (index < text.length) {
        if (text[index] === '\\') { index += 2; continue; }
        if (text[index] === '"') break;
        index++;
      }
      if (depth === 1 && expectsMember) {
        const name: unknown = JSON.parse(text.slice(start, index + 1));
        if (typeof name !== 'string') return true;
        if (seen.has(name)) return true;
        seen.add(name);
        expectsMember = false;
      }
      continue;
    }
    if (character === '{' || character === '[') {
      depth++;
      if (depth === 1 && character === '{') expectsMember = true;
    } else if (character === '}' || character === ']') depth--;
    else if (character === ',' && depth === 1) expectsMember = true;
  }
  return false;
}

/** Pure facade validation only. Native worker validation grants image/launch authority. */
export function decodeRuntimeSelection(bytes: Uint8Array, expectedProfileId: string): RuntimeSelection {
  if (!(bytes instanceof Uint8Array) || !isProfileUuid(expectedProfileId)) fail('invalid-argument');
  if (bytes.byteLength === 0 || bytes.byteLength > maxSelectionBytes) fail('selection-mismatch');
  let text: string;
  let parsed: unknown;
  try {
    text = decoder.decode(new Uint8Array(bytes));
    parsed = JSON.parse(text) as unknown;
    if (hasDuplicateRootMember(text)) fail('selection-mismatch');
  } catch { return fail('selection-mismatch'); }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) fail('selection-mismatch');
  const record = parsed as Record<string, unknown>;
  const names = Object.keys(record);
  if (names.length !== fields.length || names.some(name => !fields.includes(name))) fail('selection-mismatch');
  if (record.format !== 'selected-runtime-v1' || !isProfileUuid(record.profileId) ||
      record.profileId !== expectedProfileId || typeof record.digest !== 'string' || !digest.test(record.digest) ||
      !isPositiveUint32(record.runtimeContract) || !isPositiveUint32(record.daemonSchema) ||
      !isUuid(record.activationEpoch)) fail('selection-mismatch');
  return Object.freeze({
    format: record.format,
    profileId: record.profileId,
    digest: record.digest,
    runtimeContract: record.runtimeContract,
    daemonSchema: record.daemonSchema,
    activationEpoch: record.activationEpoch,
  });
}
