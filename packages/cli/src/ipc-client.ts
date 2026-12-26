import { beginHelloPhase, type HelloObserver, type HelloPhaseEnd } from "@kommutator/agentd/hello-observer";
import { connect, type Socket } from "node:net";
import { spawn } from "node:child_process";
import { MAX_FRAME_BYTES, IpcHello, PROTOCOL_VERSION, RUNTIME_CONTRACT } from "@kommutator/protocol/hello";
import { pathsFor } from "@kommutator/agentd/paths";
import * as z from "zod";
import { isCodexClient } from "./codex.js";

export type Hello = z.input<typeof IpcHello>;
export interface RpcClient {
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  close(): void;
}

export const IPC_TRANSPORT_CLOSED = -32032;

export interface IpcDiagnostic {
  phase: "ipc-connect" | "ipc-hello" | "ipc-request";
  reason: "timeout" | "rpc-rejected" | "transport-error";
}
export class IpcError extends Error {
  constructor(message: string, readonly code?: number, readonly diagnostic?: IpcDiagnostic) { super(message); }
}

export function isUncertainIpcRequest(error: unknown): boolean {
  if (!(error instanceof Error) || !("diagnostic" in error)) return false;
  const diagnostic = error.diagnostic;
  return diagnostic !== null && typeof diagnostic === "object" && "phase" in diagnostic && "reason" in diagnostic &&
    diagnostic.phase === "ipc-request" && (diagnostic.reason === "timeout" || diagnostic.reason === "transport-error");
}

const Reply = z.object({ jsonrpc: z.literal("2.0"), id: z.number().int(),
  result: z.unknown().optional(), error: z.object({ code: z.number(), message: z.string() }).optional() })
  .refine((reply) => Object.hasOwn(reply, "result") !== Object.hasOwn(reply, "error"), "Expected exactly one result or error");

/** Spawn the current installed entrypoint, not a possibly different `kom` on PATH. */
export function spawnDaemon(): void {
  const entry = process.argv[1];
  if (!entry) throw new Error("Cannot locate the kom entrypoint");
  const child = spawn(process.execPath, [entry, "daemon", "run"], {
    detached: true, stdio: "ignore", env: process.env,
  });
  child.on("error", () => { /* The next connection attempt reports startup failure. */ });
  child.unref();
}

export function claudeOwnerPid(): number {
  if (process.env.KOM_PLUGIN_PROFILE === "claude-code") {
    return z.coerce.number().int().positive().parse(process.env.KOM_CLAUDE_OWNER_PID);
  }
  return process.ppid;
}

export function shimHello(clientInfo?: { name: string; version?: string }): Hello {
  const codex = isCodexClient(clientInfo);
  const claude = !codex && /claude/i.test(clientInfo?.name ?? "");
  const vendorId = claude ? process.env.CLAUDE_CODE_SESSION_ID : undefined;
  return IpcHello.parse({
    client: "shim", protocol_version: PROTOCOL_VERSION, runtime_contract: RUNTIME_CONTRACT, pid: process.pid, ppid: claude ? claudeOwnerPid() : process.ppid,
    cwd: process.cwd(), vendor: codex ? "codex" : claude ? "claude-code" : "other",
    ...(vendorId ? { vendor_session_id: vendorId } : {}),
    ...(process.env.KOM_PROJECT ? { project_key: process.env.KOM_PROJECT } : {}),
    ...(clientInfo ? { client_info: clientInfo } : {}),
    ...(!codex && process.env.KOM_CLAUDE_INBOUND_POLICY ? { inbound_policy: process.env.KOM_CLAUDE_INBOUND_POLICY } : {}),
  });
}

export function cliHello(): Hello {
  return IpcHello.parse({ client: "cli", protocol_version: PROTOCOL_VERSION, pid: process.pid, ppid: process.ppid, cwd: process.cwd(),
    ...(process.env.KOM_PROJECT ? { project_key: process.env.KOM_PROJECT } : {}),
  });
}

interface Options {
  hello: () => Hello;
  helloObserver?: HelloObserver;
  endpoint?: string;
  timeoutMs?: number;
  lazyStart?: boolean;
  retries?: number;
  spawn?: () => void;
}

/** Reconnect between calls, but never replay a call whose reply was lost. The daemon owns replay. */
export class IpcClient implements RpcClient {
  private socket: Socket | undefined;
  private connecting: Promise<void> | undefined;
  private nextId = 1;
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout; phase: IpcDiagnostic["phase"]; helloPhase?: HelloPhaseEnd }>();
  private buffer = "";
  private closed = false;
  private cancelOpening: (() => void) | undefined;
  private cancelWait: (() => void) | undefined;
  private helloBound: boolean | undefined;
  private timedOutOnConnection = false;
  private trackedPreparation: Promise<void> | undefined;
  constructor(private readonly options: Options) {}

  async call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    if (method === "operation.submit") await this.prepareTrackedSubmission();
    for (;;) {
      if (this.trackedPreparation) await this.trackedPreparation;
      await this.ensureConnected(method !== "operation.status");
      // A concurrent preparation may have started while this call awaited hello.
      if (this.trackedPreparation || this.connecting) continue;
      return this.request(method, params);
    }
  }

  private async prepareTrackedSubmission(): Promise<void> {
    if (this.trackedPreparation) return this.trackedPreparation;
    this.trackedPreparation = (async () => {
      await this.ensureConnected();
      if (this.helloBound !== false) return;
      if (this.pending.size > 0 || this.timedOutOnConnection) throw new IpcError("unbound connection has pending work; tracked mutation was not dispatched", -32020);
      this.disconnect(new IpcError("preparing a fresh bound connection before tracked submission"));
      await this.ensureConnected();
      if (this.helloBound === false) throw new IpcError("session remains unbound; tracked mutation was not dispatched", -32020);
    })();
    try { await this.trackedPreparation; } finally { this.trackedPreparation = undefined; }
  }

  close(): void {
    this.closed = true;
    this.cancelOpening?.();
    this.cancelWait?.();
    this.disconnect(new IpcError("IPC client closed"));
  }

  private disconnect(error: Error): void {
    const socket = this.socket;
    this.socket = undefined;
    this.helloBound = undefined;
    this.timedOutOnConnection = false;
    socket?.destroy();
    for (const waiter of this.pending.values()) { clearTimeout(waiter.timer); waiter.helloPhase?.("failure"); waiter.reject(error); }
    this.pending.clear();
    this.buffer = "";
  }

  private async ensureConnected(allowStart = true): Promise<void> {
    if (this.closed) throw new IpcError("IPC client closed");
    if (this.connecting) return this.connecting;
    if (this.socket && !this.socket.destroyed) return;
    this.connecting = this.open(allowStart);
    try { await this.connecting; } finally { this.connecting = undefined; }
  }

  private async open(allowStart: boolean): Promise<void> {
    const deadline = performance.now() + (this.options.timeoutMs ?? 5_000);
    const remaining = () => Math.max(0, deadline - performance.now());
    for (let attempt = 0; ; attempt++) {
      if (this.closed) throw new IpcError("IPC client closed");
      try {
        if (remaining() <= 0) throw new IpcError("Daemon startup timed out; check kom init and kom daemon run", undefined, { phase: "ipc-connect", reason: "timeout" });
        const connected = beginHelloPhase(this.options.helloObserver, "client-connect", remaining());
        try { await this.openSocket(remaining()); connected?.("end"); }
        catch (error) { connected?.("failure"); throw error; }
        if (this.closed) throw new IpcError("IPC client closed");
        const hello: unknown = await this.request("ipc.hello", this.options.hello(), remaining());
        const binding = z.object({ bound: z.boolean().optional() }).safeParse(hello);
        this.helloBound = binding.success ? binding.data.bound : undefined;
        return;
      } catch (error) {
        this.disconnect(error instanceof Error ? error : new IpcError("IPC connection failed"));
        const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
        if (code !== "ENOENT" && code !== "ECONNREFUSED") throw error;
        if (!this.options.lazyStart || !allowStart) throw error;
        if (attempt === 0) (this.options.spawn ?? spawnDaemon)();
        if ((this.options.retries !== undefined && attempt >= this.options.retries) || remaining() <= 0 || this.closed) throw new IpcError("Daemon unavailable; check kom init and kom daemon run");
        await new Promise<void>((resolve, reject) => {
          const finish = () => { this.cancelWait = undefined; resolve(); };
          const timer = setTimeout(finish, Math.min(50 * 2 ** Math.min(attempt, 4), 500, remaining()));
          this.cancelWait = () => { clearTimeout(timer); this.cancelWait = undefined; reject(new IpcError("IPC client closed")); };
        });
      }
    }
  }

  private openSocket(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = connect(this.options.endpoint ?? pathsFor().ipc);
      this.socket = socket;
      socket.setEncoding("utf8");
      let established = false;
      const transportPhase = (): IpcDiagnostic["phase"] => !established ? "ipc-connect"
        : this.socket === socket && [...this.pending.values()].some(waiter => waiter.phase === "ipc-hello") ? "ipc-hello" : "ipc-request";
      const timer = setTimeout(() => { this.cancelOpening = undefined; socket.destroy(); reject(new IpcError("IPC connection timed out", undefined, { phase: "ipc-connect", reason: "timeout" })); }, Math.max(1, timeoutMs));
      this.cancelOpening = () => { clearTimeout(timer); this.cancelOpening = undefined; socket.destroy(); reject(new IpcError("IPC client closed")); };
      socket.once("connect", () => { established = true; clearTimeout(timer); this.cancelOpening = undefined; resolve(); });
      socket.on("error", (error) => {
        clearTimeout(timer);
        if (this.socket !== socket) return;
        this.cancelOpening = undefined;
        // Preserve the original OS error and code; attach only local fixed phase metadata.
        Object.assign(error, { diagnostic: { phase: transportPhase(), reason: "transport-error" } satisfies IpcDiagnostic });
        reject(error); if (this.socket === socket) this.disconnect(error);
      });
      socket.on("close", () => {
        clearTimeout(timer);
        if (!established) reject(new IpcError("IPC transport closed before connection", IPC_TRANSPORT_CLOSED, { phase: "ipc-connect", reason: "transport-error" }));
        if (this.socket === socket) {
          this.cancelOpening = undefined;
          this.disconnect(new IpcError("Daemon disconnected; delivery state may be uncertain; do not resend blindly", IPC_TRANSPORT_CLOSED, { phase: transportPhase(), reason: "transport-error" }));
        }
      });
      socket.on("data", (chunk: string) => {
        if (this.socket !== socket) return;
        this.buffer += chunk;
        if (Buffer.byteLength(this.buffer) > MAX_FRAME_BYTES && !this.buffer.includes("\n")) {
          this.disconnect(new IpcError("Oversized IPC frame")); return;
        }
        let end: number;
        while ((end = this.buffer.indexOf("\n")) >= 0) {
          const line = this.buffer.slice(0, end); this.buffer = this.buffer.slice(end + 1);
          try {
            if (Buffer.byteLength(line) > MAX_FRAME_BYTES) throw new Error("Oversized IPC frame");
            const reply = Reply.parse(JSON.parse(line) as unknown);
            const waiter = this.pending.get(reply.id);
            if (!waiter) continue;
            // A complete validated reply matched its waiter; this does not time decoding.
            if (waiter.phase === "ipc-hello") beginHelloPhase(this.options.helloObserver, "client-hello-receive")?.("end");
            clearTimeout(waiter.timer); this.pending.delete(reply.id);
            waiter.helloPhase?.(reply.error ? "failure" : "end");
            if (reply.error) waiter.reject(new IpcError(reply.error.message, reply.error.code, { phase: waiter.phase, reason: "rpc-rejected" }));
            else waiter.resolve(reply.result);
          } catch { this.disconnect(new IpcError("Malformed IPC response")); return; }
        }
      });
    });
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs = this.options.timeoutMs ?? 5_000): Promise<unknown> {
    if (timeoutMs <= 0) return Promise.reject(new IpcError("IPC connection deadline exceeded"));
    const socket = this.socket;
    if (!socket || socket.destroyed) return Promise.reject(new IpcError("Daemon unavailable"));
    const id = this.nextId++;
    const phase = method === "ipc.hello" ? "ipc-hello" : "ipc-request";
    const frame = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
    if (Buffer.byteLength(frame) > MAX_FRAME_BYTES) return Promise.reject(new IpcError("Oversized IPC request"));
    return new Promise((resolve, reject) => {
      const observed = phase === "ipc-hello" ? beginHelloPhase(this.options.helloObserver, "client-hello-wait", timeoutMs) : undefined;
      const timer = setTimeout(() => {
        if (phase === "ipc-hello") beginHelloPhase(this.options.helloObserver, "client-hello-timeout")?.("end");
        observed?.("failure");
        this.timedOutOnConnection = true;
        this.pending.delete(id);
        reject(new IpcError("Daemon request timed out; delivery state may be uncertain; do not resend blindly", undefined, { phase, reason: "timeout" }));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, phase, ...(observed ? { helloPhase: observed } : {}) });
      socket.write(frame, (error) => {
        if (error && this.socket === socket) {
          Object.assign(error, { diagnostic: { phase, reason: "transport-error" } satisfies IpcDiagnostic });
          this.disconnect(error);
        }
      });
    });
  }
}
