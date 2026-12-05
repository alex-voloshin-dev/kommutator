// Control-only fake Node-API seam; no target-native qualification is claimed.
import { createPrivateIpc } from '../dist/ipc-core.js';
import { createProfileHandle } from '../dist/profile-access.js';

export const options = { timeoutMs: 1000 };
export const server = { pid: 123, birth: 'windows-filetime-v1:123456' };
export const tick = () => new Promise(resolve => setImmediate(resolve));
export const error = code => Object.assign(new Error(code), { code });
const resolved = value => ({ promise: Promise.resolve(value), cancel() {} });
let globalBytes = 0;
export class FakeConnection {
  state = 'open'; facts = { principal: 'test', pid: 123, birth: server.birth, profileId: 'test-profile' };
  adopted = false; readable = null; eofCallback = null; queue = []; pendingRead = undefined;
  credits = { in: 0, out: 0 }; peak = { in: 0, out: 0 }; writer = undefined;
  writes = []; writeCalls = 0; failWrite = 0; claims = 0; acks = []; delays = [];
  closed = new Promise(resolve => { this.resolveClose = resolve; });
  reserveBytes(direction, bytes) {
    if (!Number.isInteger(bytes) || bytes < 1 || this.credits[direction] + bytes > 2097152 || globalBytes + bytes > 33554432) throw error('resource-limit');
    this.credits[direction] += bytes; globalBytes += bytes; this.peak[direction] = Math.max(this.peak[direction], this.credits[direction]);
  }
  releaseBytes(direction, bytes) {
    if (bytes < 1 || this.credits[direction] < bytes) throw new Error(`credit underflow ${direction}: ${this.credits[direction]} - ${bytes}`);
    this.credits[direction] -= bytes; globalBytes -= bytes;
  }
  push(bytes) { this.queue.push(typeof bytes === 'string' ? Buffer.from(bytes) : bytes); this.flush(); this.readable?.(); }
  flush() {
    if (!this.pendingRead || !this.queue.length && this.state === 'open') return;
    const pending = this.pendingRead; this.pendingRead = undefined;
    let bytes = this.queue.shift() ?? null;
    if (bytes && bytes.byteLength > pending.maxBytes) {
      this.queue.unshift(bytes.subarray(pending.maxBytes)); bytes = bytes.subarray(0, pending.maxBytes);
    }
    if (bytes) bytes = new Uint8Array(bytes);
    if (bytes && this.adopted) this.reserveBytes('in', bytes.byteLength);
    pending.resolve(bytes);
    if (this.queue.length) queueMicrotask(() => this.readable?.());
  }
  read(maxBytes, timeout) {
    if (this.pendingRead) throw error('resource-limit');
    if (this.state === 'closed') return { promise: Promise.reject(error('closed')), cancel() {} };
    let reject;
    const promise = new Promise((resolve, no) => { reject = no; this.pendingRead = { resolve, reject: no, maxBytes }; });
    this.flush();
    return { promise, cancel: () => { if (this.pendingRead?.reject === reject) this.pendingRead = undefined; reject(error('cancelled')); } };
  }
  write(bytes) { if (this.adopted) throw error('resource-limit'); this.writes.push(Buffer.from(bytes)); return resolved(); }
  recheck() { return resolved(this.state === 'closed' ? 'dead' : 'alive'); }
  setReadable(callback) { if (callback && this.readable) throw error('resource-limit'); this.readable = callback; }
  onEof(callback) { if (callback && this.eofCallback) throw error('resource-limit'); this.eofCallback = callback; }
  adoptFraming() { if (this.adopted) throw error('resource-limit'); this.adopted = true; }
  claimRequest() { if (this.state !== 'open') return false; this.claims++; return true; }
  eof() { if (this.state !== 'open') return; this.state = 'eof-draining'; this.eofCallback?.(); this.flush(); this.readable?.(); }
  acknowledgeEof(reason) { this.acks.push(reason); this.fail(reason); }
  fail(reason) {
    if (this.state === 'closed') return;
    this.state = 'closed'; const pending = this.pendingRead; this.pendingRead = undefined;
    pending?.reject(error(reason)); this.resolveClose(reason);
  }
  close() { this.fail('closed'); return Promise.resolve('closed'); }
  acquireWriter(expected, timeout) {
    if (this.writer || this.state !== 'open') throw error('resource-limit');
    const end = performance.now() + timeout; let written = 0, last;
    const writer = {
      write: (bytes, left) => {
        this.writeCalls++;
        if (this.failWrite === this.writeCalls) throw error('resource-limit');
        if (this.state !== 'open') throw error('closed');
        if (left > timeout || performance.now() >= end) throw error('timeout');
        this.reserveBytes('out', bytes.byteLength);
        this.writes.push(Buffer.from(bytes)); written += bytes.byteLength; last = bytes.at(-1);
        this.releaseBytes('out', bytes.byteLength);
        this.delays.push(left);
        return resolved();
      },
      finish: () => { if (written !== expected || last !== 10 || performance.now() >= end) throw error('invalid-argument'); this.writer = undefined; },
      cancel: () => { this.writer = undefined; if (written && this.state !== 'eof-draining') this.fail('cancelled'); },
    };
    this.writer = writer; return writer;
  }
}
export async function fixture(raw = new FakeConnection()) {
  const nativeProfile = {};
  const profile = createProfileHandle(nativeProfile, {}, {});
  const calls = [];
  const listener = { closed: new Promise(() => {}), accept: () => resolved(raw), close: () => Promise.resolve('closed') };
  const binding = {
    connect(...args) { calls.push(['connect', ...args]); return resolved(raw); },
    listen(...args) { calls.push(['listen', ...args]); return resolved(listener); },
  };
  const ipc = createPrivateIpc(binding);
  const connection = await ipc.connect(profile, server, options);
  return { raw, ipc, connection, profile, calls, binding, listener };
}
