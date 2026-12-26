import { IpcError, isUncertainIpcRequest, type RpcClient, type Hello } from "./ipc-client.js";
import type { ActiveClaudeRegistration } from "./plugin-context.js";

/** A long-lived MCP process follows observed hook generations, never its stale launch ID. */
export class ClaudePluginClient implements RpcClient {
  private pinned: { generation: string; client: RpcClient } | undefined;
  private pendingLookups = new Map<string, { generation: string; client: RpcClient }>();
  constructor(private readonly options: {
    resolve: () => Promise<ActiveClaudeRegistration>;
    prepare: (hello: Hello, method: string) => Promise<void>;
    shim: (hello: Hello) => RpcClient;
    hook: (hello: Hello) => RpcClient;
  }) {}
  private async unchanged(generation: string): Promise<void> {
    if ((await this.options.resolve()).generation !== generation) throw new IpcError("Claude conversation changed during this call; inspect its outcome before retrying mutations", -32020);
  }
  async statusForSubmit(operationId: string): Promise<unknown> {
    const anchor = this.pendingLookups.get(operationId);
    this.pendingLookups.delete(operationId);
    if (!anchor) throw new IpcError("Original Claude submit was not dispatched by this client", -32020);
    await this.unchanged(anchor.generation);
    const result = await anchor.client.call("operation.status", { operation_id: operationId });
    await this.unchanged(anchor.generation);
    return result;
  }
  async call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const observed = await this.options.resolve();
    await this.options.prepare(observed.hello, method);
    await this.unchanged(observed.generation);
    if (this.pinned?.generation !== observed.generation) {
      this.pinned?.client.close();
      this.pinned = { generation: observed.generation, client: this.options.shim(observed.hello) };
    }
    let client = this.pinned.client;
    if (method === "operation.status") {
      const result = await client.call(method, params);
      await this.unchanged(observed.generation);
      return result;
    }
    // Check tracked authority locally: whoami needs hub topics and can prevent offline admission.
    try { await client.call(method === "operation.submit" ? "operation.status" : "whoami",
      method === "operation.submit" ? { operation_id: params.operation_id } : {}); }
    catch (error) {
      if (!(error instanceof IpcError) || error.code !== -32020) throw error;
      await this.unchanged(observed.generation);
      const registration = this.options.hook(observed.hello);
      try { await registration.call("whoami"); } finally { registration.close(); }
      await this.unchanged(observed.generation);
      // Retirement fences existing peers. Successful hook recovery needs a new shim,
      // even when the current conversation generation itself did not change.
      if (this.pinned?.client === client) {
        client.close();
        this.pinned = { generation: observed.generation, client: this.options.shim(observed.hello) };
      }
      if (this.pinned?.generation !== observed.generation) throw new IpcError("Claude conversation changed during recovery; call again for the current conversation", -32020);
      client = this.pinned.client;
    }
    await this.unchanged(observed.generation);
    const operationId = method === "operation.submit" && typeof params.operation_id === "string" ? params.operation_id : undefined;
    if (operationId) this.pendingLookups.set(operationId, { generation: observed.generation, client });
    try {
      const result = await client.call(method, params);
      await this.unchanged(observed.generation);
      if (operationId && !(result !== null && typeof result === "object" && "outcome" in result && result.outcome === "unknown")) {
        this.pendingLookups.delete(operationId);
      }
      return result;
    } catch (error) {
      if (operationId && !isUncertainIpcRequest(error)) this.pendingLookups.delete(operationId);
      throw error;
    }
  }
  close(): void { this.pinned?.client.close(); this.pinned = undefined; this.pendingLookups.clear(); }
}
