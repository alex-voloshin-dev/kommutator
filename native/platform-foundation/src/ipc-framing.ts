// Dormant JSON-RPC framing. Transport admission is not ipc.hello/session authority.
import { adoptFramingConnection, checkedOptions, exactObject, ipcError, runTicket, signalAborted, addAbort, removeAbort,
  type FramingAccess } from './ipc-core.js';
import type { CloseReason, NativeConnection, OperationOptions } from './ipc-types.js';

export type RpcId = number | string;
export interface RpcRequest { jsonrpc: '2.0'; id?: RpcId | null; method: string; params?: unknown }
export type RpcResponse = { jsonrpc: '2.0'; id: RpcId | null; result: unknown } |
  { jsonrpc: '2.0'; id: RpcId | null; error: { code: number; message: string } };
export type OutboundRequest = Omit<RpcRequest, 'id'> & { id?: number | null };
// Outgoing ID-bearing requests use strictly increasing positive safe integers,
// shared by send/request, and burn their ID on admission even after failure.
// Replies to inbound string IDs and omitted/null-ID notifications are unchanged.
export interface FramedConnection {
  send(envelope: OutboundRequest | RpcResponse, options: OperationOptions): Promise<void>;
  next(options: OperationOptions): Promise<RpcRequest>;
  request(envelope: RpcRequest & { id: number }, options: OperationOptions): Promise<RpcResponse>;
  close(): Promise<'closed' | 'cleanup-pending'>;
}
const FRAME = 1048576, CHUNK = 16384;
let frames = 0, responses = 0;
const capacityWaiters = new Set<() => void>();
function wakeCapacity(): void { for (const wake of capacityWaiters) wake(); }
function id(value: unknown): value is RpcId {
  return typeof value === 'string' ? value.length <= 100 : typeof value === 'number' && Number.isSafeInteger(value);
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function requestEnvelope(value: unknown): value is RpcRequest {
  return record(value) && value.jsonrpc === '2.0' && typeof value.method === 'string' &&
    (!Object.hasOwn(value, 'id') || value.id === null || id(value.id)) &&
    !Object.hasOwn(value, 'result') && !Object.hasOwn(value, 'error');
}
function responseEnvelope(value: unknown): value is RpcResponse {
  if (!record(value) || value.jsonrpc !== '2.0' || !Object.hasOwn(value, 'id') ||
      value.id !== null && !id(value.id) || Object.hasOwn(value, 'method') ||
      Object.hasOwn(value, 'result') === Object.hasOwn(value, 'error')) return false;
  return !Object.hasOwn(value, 'error') || record(value.error) &&
    typeof value.error.code === 'number' && Number.isFinite(value.error.code) && typeof value.error.message === 'string';
}
// Bounded data-only serialization: no getters/toJSON, inherited fields, cycles or
// unbounded intermediate JSON string. Limits count actual UTF-8 output bytes.
function serialize(value: unknown): { text: string; bytes: number } {
  const parts: string[] = []; const parents = new Set<object>(); let bytes = 0, nodes = 0;
  const put = (part: string) => {
    const size = Buffer.byteLength(part);
    if (bytes + size > FRAME) throw ipcError('resource-limit');
    bytes += size; parts.push(part);
  };
  const string = (text: string) => {
    if (text.length > FRAME) throw ipcError('resource-limit');
    put('"');
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + 4096, text.length);
      if (end < text.length && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end--;
      put(JSON.stringify(text.slice(start, end)).slice(1, -1)); start = end;
    }
    put('"');
  };
  const visit = (item: unknown, depth: number): void => {
    if (++nodes > 65536 || item !== null && typeof item === 'object' && depth > 64) throw ipcError('resource-limit');
    if (item === null) { put('null'); return; }
    if (typeof item === 'string') { string(item); return; }
    if (typeof item === 'boolean') { put(item ? 'true' : 'false'); return; }
    if (typeof item === 'number' && Number.isFinite(item)) { put(String(item)); return; }
    if (!item || typeof item !== 'object' || parents.has(item)) throw ipcError('invalid-argument');
    const descriptors = Object.getOwnPropertyDescriptors(item);
    if (Object.values(descriptors).some(d => !Object.hasOwn(d, 'value'))) throw ipcError('invalid-argument');
    parents.add(item);
    if (Array.isArray(item)) {
      if (item.length > 65536) throw ipcError('resource-limit');
      put('[');
      for (let i = 0; i < item.length; i++) { if (i) put(','); visit(descriptors[String(i)]?.value ?? null, depth + 1); }
      put(']');
    } else {
      if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) throw ipcError('invalid-argument');
      put('{'); let first = true;
      for (const [key, d] of Object.entries(descriptors)) {
        if (!d.enumerable || d.value === undefined) continue;
        if (++nodes > 65536) throw ipcError('resource-limit');
        if (!first) put(','); first = false; string(key); put(':'); visit(d.value, depth + 1);
      }
      put('}');
    }
    parents.delete(item);
  };
  visit(value, 1);
  return { text: parts.join(''), bytes };
}
// Count structural depth and data/key nodes before JSON.parse allocates its object
// graph. String escapes are skipped; the JSON parser still owns grammar validity.
function checkJsonComplexity(text: string): void {
  let depth = 0, nodes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (++nodes > 65536) throw ipcError('resource-limit');
      for (i++; i < text.length; i++) { if (text[i] === '\\') i++; else if (text[i] === '"') break; }
    } else if (c === '{' || c === '[') {
      if (++nodes > 65536 || ++depth > 64) throw ipcError('resource-limit');
    } else if (c === '}' || c === ']') depth--;
    else if (c && /[0-9tfn-]/.test(c)) {
      if (++nodes > 65536) throw ipcError('resource-limit');
      while (i + 1 < text.length && !/[\s,\]}]/.test(text[i + 1] ?? '')) i++;
    }
  }
}
function outboundShape(value: RpcRequest | RpcResponse): Record<string, unknown> {
  const shape = exactObject(value, ['jsonrpc'], ['id', 'method', 'params', 'result', 'error']);
  if (Object.hasOwn(shape, 'error')) shape.error = exactObject(shape.error, ['code', 'message']);
  if (!requestEnvelope(shape) && !responseEnvelope(shape)) throw ipcError('invalid-argument');
  return shape;
}
interface ByteFrame { buffer: Uint8Array; used: number; capacity: number }
interface QueuedFrame { value: RpcRequest; bytes: number }
interface Pending {
  settle(value: RpcResponse): void;
  fail(reason: CloseReason): void;
}
export function createFramedConnection(connection: NativeConnection): FramedConnection {
  return adoptFramingConnection(connection, create);
}
function create(access: FramingAccess): FramedConnection {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const pending = new Map<RpcId, Pending>();
  const queue: QueuedFrame[] = [];
  let partial: ByteFrame = { buffer: new Uint8Array(0), used: 0, capacity: 0 };
  let incoming: { bytes: Uint8Array; offset: number } | undefined;
  let complete: ByteFrame | undefined;
  let queuedBytes = 0, lastIssuedRequestId = 0;
  let reading = false, scheduled = false, pumping = false, ended = false, writing = false;
  let ready = false, readEnd = false, localFrames = 0;
  let waiter: { resolve(value: RpcRequest): void; reject(error: Error): void; clear(): void } | undefined;
  const state = () => access.state;
  const release = (direction: 'in' | 'out', bytes: number) => { if (bytes) access.releaseBytes(direction, bytes); };
  const dropFrame = (bytes: number) => { queuedBytes -= bytes; release('in', bytes); localFrames--; frames--; wakeCapacity(); };
  const dropQueue = () => { while (queue.length) { const value = queue.shift(); if (value) dropFrame(value.bytes); } };
  const terminate = (reason: CloseReason) => {
    if (ended) return; ended = true;
    access.setReadable(null); access.onEof(null); capacityWaiters.delete(schedule);
    dropQueue();
    if (complete) { release('in', complete.capacity); complete = undefined; }
    release('in', partial.capacity); partial = { buffer: new Uint8Array(0), used: 0, capacity: 0 };
    if (incoming) { release('in', incoming.bytes.byteLength); incoming = undefined; }
    if (waiter) { const waiting = waiter; waiter = undefined; waiting.clear(); waiting.reject(ipcError(reason)); }
    for (const value of [...pending.values()]) value.fail(reason);
  };
  const fail = (reason: CloseReason) => { if (!ended) { access.fail(reason); terminate(reason); } };
  const take = (): RpcRequest | undefined => {
    if (ended || state() !== 'open') { dropQueue(); return undefined; }
    const value = queue.shift();
    if (!value) return undefined;
    dropFrame(value.bytes);
    if (!access.claimRequest()) { dropQueue(); return undefined; }
    return value.value;
  };
  const fulfill = () => {
    if (!waiter) return;
    const value = take();
    if (!value) return;
    const waiting = waiter; waiter = undefined; waiting.clear(); waiting.resolve(value);
  };
  function schedule(): void {
    if (ended || scheduled) return;
    scheduled = true;
    setImmediate(() => { scheduled = false; void pump().catch(() => fail('io-unavailable')); });
  }
  function capacityFor(required: number): number {
    if (required > FRAME) throw ipcError('resource-limit');
    return required <= partial.capacity ? partial.capacity : Math.min(FRAME, Math.max(256, partial.capacity * 2, required));
  }
  function grow(required: number): void {
    const capacity = capacityFor(required);
    if (capacity === partial.capacity) return;
    access.reserveBytes('in', capacity);
    let buffer: Uint8Array;
    try { buffer = new Uint8Array(capacity); buffer.set(partial.buffer.subarray(0, partial.used)); }
    catch (error) { release('in', capacity); throw error; }
    release('in', partial.capacity); partial = { buffer, used: partial.used, capacity };
  }
  function parse(frame: ByteFrame): void {
    const used = frame.used;
    let stringCharged = false, objectCharged = false, retained = false;
    try {
      access.reserveBytes('in', used); stringCharged = true;
      let text = decoder.decode(frame.buffer.subarray(0, used));
      const capacity = frame.capacity;
      frame.buffer = new Uint8Array(0); frame.capacity = 0;
      release('in', capacity);
      checkJsonComplexity(text);
      access.reserveBytes('in', used); objectCharged = true;
      const parsed: unknown = JSON.parse(text);
      text = ''; release('in', used); stringCharged = false;
      if (ended || state() === 'closed') return;
      if (responseEnvelope(parsed)) {
        if (parsed.id !== null) pending.get(parsed.id)?.settle(parsed);
        return;
      }
      if (!requestEnvelope(parsed)) throw ipcError('invalid-argument');
      if (state() !== 'open') return;
      queue.push({ value: parsed, bytes: used }); queuedBytes += used; localFrames++; frames++; retained = true;
      fulfill();
    } finally {
      release('in', frame.capacity);
      if (stringCharged) release('in', used);
      if (objectCharged && !retained) release('in', used);
    }
  }
  async function pump(): Promise<void> {
    if (pumping || ended) return;
    pumping = true;
    try {
      let processed = 0, waitingForQueue = false;
      if (state() === 'closed') { terminate('closed'); return; }
      if (state() === 'eof-draining') { dropQueue(); ready = true; }
      while (!ended && processed < 16) {
        if (state() === 'closed') { terminate('closed'); return; }
        if (state() === 'eof-draining') { dropQueue(); ready = true; }
        if (complete) {
          if (state() === 'open' && (localFrames >= 16 || frames >= 64)) { waitingForQueue = true; break; }
          // Keep one complete frame charged, without reading ahead, until earlier
          // request consumers release enough local storage for conversion. The
          // native global ledger still independently accepts/refuses every copy.
          const peak = queuedBytes + (incoming?.bytes.byteLength ?? 0) + complete.capacity + complete.used;
          if (peak > FRAME * 2 && queue.length) { waitingForQueue = true; break; }
          const frame = complete; complete = undefined;
          parse(frame); processed++;
          continue;
        }
        if (!incoming) {
          if (readEnd || !ready || reading || localFrames >= 16 || frames >= 64) break;
          reading = true; ready = false;
          let bytes: Uint8Array | null;
          const maxBytes = Math.min(CHUNK, FRAME + 1 - partial.used);
          try { bytes = await runTicket({ timeoutMs: 5000 }, () => access.read(maxBytes, 5000)); }
          finally { reading = false; }
          if (bytes === null) { readEnd = true; break; }
          if (ended || state() === 'closed') { release('in', bytes.byteLength); break; }
          incoming = { bytes, offset: 0 }; if (state() === 'eof-draining') ready = true;
        }
        if (localFrames >= 16 || frames >= 64) break;
        const current = incoming;
        const newline = current.bytes.indexOf(10, current.offset);
        const end = newline < 0 ? current.bytes.byteLength : newline;
        const size = end - current.offset;
        const capacity = capacityFor(partial.used + size);
        const carrySize = newline >= 0 ? current.bytes.byteLength - end - 1 : 0;
        const growthPeak = queuedBytes + partial.capacity + current.bytes.byteLength +
          (capacity === partial.capacity ? 0 : capacity);
        const carryPeak = queuedBytes + capacity + current.bytes.byteLength + carrySize;
        if (queue.length && Math.max(growthPeak, carryPeak) > FRAME * 2) {
          waitingForQueue = true; break;
        }
        grow(partial.used + size);
        partial.buffer.set(current.bytes.subarray(current.offset, end), partial.used); partial.used += size;
        current.offset = end + (newline >= 0 ? 1 : 0);
        if (current.offset === current.bytes.byteLength) {
          const charge = current.bytes.byteLength;
          current.bytes = new Uint8Array(0); incoming = undefined;
          release('in', charge);
        } else if (newline >= 0) {
          // The returned read owns its whole backing, including consumed prefix.
          // Reserve/copy only the carry before dropping that entire old backing.
          const carrySize = current.bytes.byteLength - current.offset;
          access.reserveBytes('in', carrySize);
          let carry: Uint8Array;
          try { carry = new Uint8Array(carrySize); carry.set(current.bytes.subarray(current.offset)); }
          catch (error) { release('in', carrySize); throw error; }
          const charge = current.bytes.byteLength;
          current.bytes = new Uint8Array(0);
          incoming = { bytes: carry, offset: 0 };
          release('in', charge);
        }
        if (newline >= 0) {
          complete = partial; partial = { buffer: new Uint8Array(0), used: 0, capacity: 0 };
        }
      }
      if (readEnd && !incoming && !complete && !ended) {
        const reason = partial.used ? 'truncated-frame' : 'eof';
        release('in', partial.capacity); partial = { buffer: new Uint8Array(0), used: 0, capacity: 0 };
        access.acknowledgeEof(reason);
      } else if (!ended && !waitingForQueue && !complete && (incoming || ready) && localFrames < 16 && frames < 64) schedule();
      else if (!ended && complete && (state() === 'eof-draining' || localFrames < 16 && frames < 64) &&
        queuedBytes + (incoming?.bytes.byteLength ?? 0) + complete.capacity + complete.used <= FRAME * 2) schedule();
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      fail(code === 'resource-limit' ? 'resource-limit' : code === 'timeout' ? 'timeout' : 'invalid-argument');
    } finally { pumping = false; }
  }
  // Subscribe terminal and EOF before any read/readiness admission.
  void access.closed.then(terminate, () => terminate('io-unavailable'));
  access.onEof(() => { dropQueue(); ready = true; schedule(); });
  access.setReadable(() => { ready = true; schedule(); });
  capacityWaiters.add(schedule);

  function issueId(value: unknown): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= lastIssuedRequestId || value < 1) throw ipcError('invalid-argument');
    // One constant-size high-water mark covers send() and request(). Admission
    // burns the ID even if serialization/submission later fails; no retry/reset.
    lastIssuedRequestId = value;
    return value;
  }
  async function send(envelope: OutboundRequest | RpcResponse, options: OperationOptions, originalDeadline?: number, reservedId = false): Promise<void> {
    const checked = checkedOptions(options);
    if (ended || state() !== 'open') throw ipcError('closed');
    if (writing) throw ipcError('resource-limit');
    // Envelope is validated from the data-only serialized form, not via getters.
    writing = true;
    let charged = 0, submitted = false;
    let writer: ReturnType<FramingAccess['acquireWriter']> | undefined;
    const deadline = originalDeadline ?? performance.now() + checked.timeoutMs;
    const remaining = () => {
      if (signalAborted(checked.signal)) throw ipcError('cancelled');
      const left = Math.floor(deadline - performance.now());
      if (left < 1) throw ipcError('timeout');
      return left;
    };
    try {
      const shape = outboundShape(envelope);
      if (requestEnvelope(shape) && shape.id !== undefined && shape.id !== null && !reservedId) issueId(shape.id);
      // Reserve the bounded serializer's pieces and joined string together before
      // allocating either. After join, only the final string remains owned.
      access.reserveBytes('out', FRAME * 2); charged = FRAME * 2;
      let encoded = serialize(shape);
      release('out', FRAME * 2 - encoded.bytes); charged = encoded.bytes;
      access.reserveBytes('out', encoded.bytes); charged += encoded.bytes;
      const bytes = Buffer.from(encoded.text, 'utf8');
      release('out', encoded.bytes); charged -= encoded.bytes;
      encoded = { text: '', bytes: 0 };
      const activeWriter = access.acquireWriter(bytes.byteLength + 1, remaining()); writer = activeWriter;
      for (let offset = 0; offset < bytes.byteLength; offset += CHUNK) {
        if (state() !== 'open') throw ipcError('closed');
        const timeoutMs = remaining(); submitted = true;
        await runTicket({ timeoutMs, ...(checked.signal ? { signal: checked.signal } : {}) },
          () => activeWriter.write(bytes.subarray(offset, Math.min(offset + CHUNK, bytes.byteLength)), timeoutMs));
      }
      const timeoutMs = remaining();
      if (state() !== 'open') throw ipcError('closed');
      access.reserveBytes('out', 1); charged++;
      const newline = new Uint8Array([10]); submitted = true;
      await runTicket({ timeoutMs, ...(checked.signal ? { signal: checked.signal } : {}) }, () => activeWriter.write(newline, timeoutMs));
      remaining(); activeWriter.finish();
    } catch (error) {
      if (submitted && state() !== 'eof-draining') fail(signalAborted(checked.signal) ? 'cancelled' : 'io-unavailable');
      try { writer?.cancel(); } catch { if (state() !== 'eof-draining') fail('io-unavailable'); }
      let code = 'io-unavailable';
      try { if (error instanceof Error && 'code' in error && typeof error.code === 'string') code = error.code; } catch { /* Fixed diagnostics only. */ }
      throw ipcError(code);
    } finally { release('out', charged); writing = false; }
  }
  const result: FramedConnection = Object.freeze({
    send(this: FramedConnection, envelope: OutboundRequest | RpcResponse, options: OperationOptions) {
      if (this !== result) return Promise.reject(ipcError('invalid-receiver'));
      return send(envelope, options);
    },
    next(this: FramedConnection, options: OperationOptions) {
      if (this !== result) return Promise.reject(ipcError('invalid-receiver'));
      let checked: OperationOptions;
      try { checked = checkedOptions(options); } catch (error) { return Promise.reject(error); }
      if (ended || state() !== 'open') return Promise.reject(ipcError('closed'));
      if (waiter) return Promise.reject(ipcError('resource-limit'));
      const value = take(); if (value) { schedule(); return Promise.resolve(value); }
      return new Promise<RpcRequest>((resolve, reject) => {
        const stop = (reason: CloseReason) => {
          if (waiter?.resolve !== resolve) return;
          waiter.clear(); waiter = undefined; reject(ipcError(reason));
        };
        const timer = setTimeout(() => stop('timeout'), checked.timeoutMs);
        const abort = () => stop('cancelled');
        waiter = { resolve, reject, clear: () => { clearTimeout(timer); removeAbort(checked.signal, abort); } };
        addAbort(checked.signal, abort);
        if (signalAborted(checked.signal)) abort(); else schedule();
      });
    },
    request(this: FramedConnection, envelope: RpcRequest & { id: number }, options: OperationOptions) {
      if (this !== result) return Promise.reject(ipcError('invalid-receiver'));
      let checked: OperationOptions, shape: Record<string, unknown>;
      try { checked = checkedOptions(options); shape = exactObject(envelope, ['jsonrpc', 'id', 'method'], ['params']); }
      catch (error) { return Promise.reject(error); }
      if (!requestEnvelope(shape)) return Promise.reject(ipcError('invalid-argument'));
      if (ended || state() !== 'open') return Promise.reject(ipcError('closed'));
      if (responses >= 64 || id(shape.id) && pending.has(shape.id)) return Promise.reject(ipcError('resource-limit'));
      let key: number;
      try { key = issueId(shape.id); } catch (error) { return Promise.reject(error); }
      responses++;
      const deadline = performance.now() + checked.timeoutMs;
      return new Promise<RpcResponse>((resolve, reject) => {
        let done = false;
        const finish = (value: RpcResponse | undefined, reason: CloseReason) => {
          if (done) return; done = true; pending.delete(key); responses--;
          clearTimeout(timer); removeAbort(checked.signal, abort);
          if (value) resolve(value); else reject(ipcError(reason));
        };
        const timer = setTimeout(() => finish(undefined, 'timeout'), checked.timeoutMs);
        const abort = () => { fail('cancelled'); finish(undefined, 'cancelled'); };
        pending.set(key, {
          settle: value => {
            if (performance.now() >= deadline) finish(undefined, 'timeout');
            else if (state() !== 'closed' && !signalAborted(checked.signal)) finish(value, 'closed');
          },
          fail: reason => finish(undefined, reason),
        });
        addAbort(checked.signal, abort);
        if (signalAborted(checked.signal)) { abort(); return; }
        const outgoing: OutboundRequest = {
          jsonrpc: '2.0', id: key, method: shape.method,
          ...(Object.hasOwn(shape, 'params') ? { params: shape.params } : {}),
        };
        void send(outgoing, checked, deadline, true).catch(error => {
          // EOF may follow a complete response even when final write observation
          // failed. Retain the original pending call only for that bounded drain.
          if (state() !== 'eof-draining') {
            const code = error instanceof Error && 'code' in error ? error.code : undefined;
            finish(undefined, code === 'timeout' || code === 'cancelled' || code === 'resource-limit' ||
              code === 'closed' || code === 'invalid-argument' ? code : 'io-unavailable');
          }
        });
      });
    },
    close(this: FramedConnection) {
      if (this !== result) return Promise.reject(ipcError('invalid-receiver'));
      terminate('closed'); return access.close();
    },
  });
  schedule();
  return result;
}
