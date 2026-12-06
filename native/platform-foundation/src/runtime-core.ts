import { types } from 'node:util';
import { nativeProfileFor } from './profile-access.js';
import type { NativeDirectory, VerifiedProfile } from './profiles-core.js';
import type { RuntimeSelection } from './runtime-selection.js';

export type SelectionResult = Readonly<{ kind: 'missing' | 'busy' }> |
  Readonly<{ kind: 'present'; revision: string; value: RuntimeSelection }>;
export type RuntimeReadOptions = Readonly<{ timeoutMs?: number; signal?: AbortSignal }>;
interface NativeTicket { readonly promise: Promise<SelectionResult>; cancel(): void }
export interface NativeRuntimeReadBinding {
  readSelection(profile: NativeDirectory, deadlineNanoseconds: bigint): NativeTicket | { kind: 'busy' };
}
const codes = new Set(['cancelled', 'deadline-expired', 'invalid-argument', 'invalid-receiver',
  'profile-closed', 'unsupported-platform', 'unsafe-path', 'resource-limit', 'selection-mismatch',
  'unsupported-selection', 'io-unavailable']);
const abortedGetter = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')?.get;

function fail(code: string): Error & { code: string } {
  const safe = codes.has(code) ? code : 'io-unavailable';
  return Object.assign(new Error(safe), { code: safe });
}
function safeError(value: unknown): Error {
  try {
    if (value && typeof value === 'object') {
      const code = Object.getOwnPropertyDescriptor(value, 'code')?.value;
      if (code === 'profile-unsafe' || code === 'unsafe-profile' || code === 'unsafe-record') return fail('unsafe-path');
      if (typeof code === 'string') return fail(code);
    }
  } catch { /* Foreign exceptions cannot supply diagnostics. */ }
  return fail('io-unavailable');
}
function options(value: RuntimeReadOptions | undefined): { timeoutMs: number; signal?: AbortSignal } {
  if (value === undefined) return { timeoutMs: 100 };
  try {
    if (!value || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)) throw fail('invalid-argument');
    const own = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some(key => key !== 'timeoutMs' && key !== 'signal') ||
        Object.values(own).some(descriptor => !Object.hasOwn(descriptor, 'value')))
      throw fail('invalid-argument');
    const timeout = Object.hasOwn(own, 'timeoutMs') ? own.timeoutMs?.value : 100;
    if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > 100)
      throw fail('invalid-argument');
    const signal: unknown = own.signal?.value;
    if (Object.hasOwn(own, 'signal')) {
      if (!abortedGetter || typeof abortedGetter.call(signal) !== 'boolean') throw fail('invalid-argument');
      return { timeoutMs: timeout, signal: signal as AbortSignal };
    }
    return { timeoutMs: timeout };
  } catch { throw fail('invalid-argument'); }
}
function isAborted(signal?: AbortSignal): boolean {
  return signal !== undefined && abortedGetter?.call(signal) === true;
}
function leftMs(deadline: bigint): number {
  return Number(deadline - process.hrtime.bigint()) / 1_000_000;
}
function freezeResult(value: SelectionResult): SelectionResult {
  if (value.kind === 'present') return Object.freeze({
    kind: 'present' as const,
    revision: value.revision,
    value: Object.freeze({ ...value.value }),
  });
  return Object.freeze({ kind: value.kind });
}

/** Internal N05 seam. This is not a package export or active daemon path. */
export function createRuntimeRead(binding: NativeRuntimeReadBinding) {
  const runtime = Object.freeze({
    async readSelection(this: unknown, profile: VerifiedProfile, rawOptions?: RuntimeReadOptions): Promise<SelectionResult> {
      const started = process.hrtime.bigint();
      if (this !== runtime) throw fail('invalid-receiver');
      const checked = options(rawOptions);
      const deadline = started + BigInt(checked.timeoutMs) * 1_000_000n;
      if (isAborted(checked.signal)) throw fail('cancelled');
      if (types.isProxy(profile)) throw fail('invalid-receiver');
      let native: NativeDirectory;
      try { native = nativeProfileFor(profile); } catch (error) { throw safeError(error); }
      if (process.hrtime.bigint() >= deadline) throw fail('deadline-expired');
      let admission: NativeTicket | { kind: 'busy' };
      try { admission = binding.readSelection(native, deadline); }
      catch (error) { throw safeError(error); }
      if ('kind' in admission) {
        if (process.hrtime.bigint() >= deadline) throw fail('deadline-expired');
        return Object.freeze({ kind: 'busy' });
      }
      const ticket = admission;
      return await new Promise<SelectionResult>((resolve, reject) => {
        let settled = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const abort = () => {
          try { ticket.cancel(); } catch { /* The public outcome is already fixed. */ }
          finish(() => reject(fail(process.hrtime.bigint() >= deadline ? 'deadline-expired' : 'cancelled')));
        };
        const expire = () => {
          try { ticket.cancel(); } catch { /* Retained native cleanup still owns the operation. */ }
          finish(() => reject(fail('deadline-expired')));
        };
        const onTimer = () => {
          if (settled) return;
          const left = leftMs(deadline);
          if (left > 0) timeout = setTimeout(onTimer, left);
          else expire();
        };
        const finish = (settle: () => void) => {
          if (settled) return;
          settled = true;
          if (timeout !== undefined) clearTimeout(timeout);
          if (checked.signal) EventTarget.prototype.removeEventListener.call(checked.signal, 'abort', abort);
          settle();
        };
        ticket.promise.then(value => {
          if (settled) return;
          if (isAborted(checked.signal)) abort();
          else if (process.hrtime.bigint() >= deadline) expire();
          else try { const frozen = freezeResult(value); finish(() => resolve(frozen)); }
          catch { finish(() => reject(fail('io-unavailable'))); }
        }, error => {
          if (settled) return;
          if (isAborted(checked.signal)) abort();
          else if (process.hrtime.bigint() >= deadline) expire();
          else finish(() => reject(safeError(error)));
        });
        if (checked.signal) EventTarget.prototype.addEventListener.call(checked.signal, 'abort', abort, { once: true });
        if (isAborted(checked.signal)) abort();
        else {
          const left = leftMs(deadline);
          if (left <= 0) expire();
          else timeout = setTimeout(onTimer, left);
        }
      });
    },
  });
  return runtime;
}
