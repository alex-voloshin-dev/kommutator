import { RELEASE_VERSION, RUNTIME_CONTRACT } from "@kommutator/protocol/hello";
import * as z from "zod";
import { IpcError, IpcClient, cliHello } from "./ipc-client.js";

const expectedRuntimeContract = RUNTIME_CONTRACT;
const Version = z.string().max(64).regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/).nullable().catch(null);
const ObservedRuntime = z.object({
  runtime_contract: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().catch(null),
  daemon: z.object({ version: Version }).catch({ version: null }),
});
type DaemonState = "stopped" | "compatible" | "incompatible" | "unavailable";
const ProbeCode = z.literal(["ENOENT", "ECONNREFUSED", "ECONNRESET", "EPIPE", "EACCES", "EPERM", "EROFS", "ETIMEDOUT",
  -32700, -32600, -32601, -32602, -32000, -32020, -32030, -32031, -32032]).nullable().catch(null);
const ProbeDetail = z.object({
  phase: z.enum(["ipc-connect", "ipc-hello", "ipc-request", "unknown"]).catch("unknown"),
  reason: z.enum(["timeout", "transport-error", "rpc-rejected", "unexpected"]).catch("unexpected"),
}).catch({ phase: "unknown", reason: "unexpected" });
const ProbeFailureInput = z.object({ code: ProbeCode, diagnostic: ProbeDetail })
  .catch({ code: null, diagnostic: { phase: "unknown", reason: "unexpected" } });
function probeFailure(error: unknown) {
  const value = ProbeFailureInput.parse(error);
  return { method: "daemon.status" as const, ...value.diagnostic, code: value.code };
}

const recovery: Partial<Record<DaemonState, string>> = {
  stopped: "The shared daemon is stopped. Resume your client with trusted SessionStart hooks, then call whoami to register and start the shared daemon. No daemon was started by this check.",
  unavailable: "Shared daemon unavailable; inspect the private local configuration and daemon log. No restart was performed.",
};
export class RuntimeCompatibilityError extends IpcError {
  constructor(readonly recovery: string) { super(recovery, -32601); }
}
function compatibilityRecovery(contract: number | null, version: string | null): string {
  version = Version.parse(version);
  if (contract !== null && (!Number.isSafeInteger(contract) || contract < 0)) contract = null;
  const versions = `Client ${RELEASE_VERSION} requires runtime contract ${expectedRuntimeContract}; daemon ${version ?? "unknown"} reports ${contract ?? "missing"}.`;
  const action = contract !== null && contract > expectedRuntimeContract
    ? "The client is older. Update this client's MCP and all lifecycle hook wiring, then launch a new client OS process with trusted SessionStart hooks (/exit, then claude --resume for Claude). Do not restart or downgrade the shared daemon."
    : contract !== null && contract < expectedRuntimeContract
      ? "The daemon is older. Upgrade all lifecycle hook wiring and MCP for the affected client. After ending active sessions affected by the upgrade, use the upgraded installed plugin's bin/manage daemon restart locally, then launch a new client OS process with trusted SessionStart hooks. Reloading plugins in the old process is insufficient."
      : "The daemon contract could not be verified. Inspect setup_status and installed versions before choosing which component to update. Do not restart the shared daemon based on missing metadata alone.";
  return `${versions} ${action} No restart was performed; compatibility does not prove session registration.`;
}
function diagnostics(daemon: DaemonState, value?: unknown, failure?: ReturnType<typeof probeFailure>) {
  const observed = ObservedRuntime.safeParse(value);
  return {
    daemon, client_version: RELEASE_VERSION, expected_runtime_contract: expectedRuntimeContract,
    ...(failure ? { probe_failure: failure } : {}),
    daemon_version: observed.success ? observed.data.daemon.version : null,
    daemon_runtime_contract: observed.success ? observed.data.runtime_contract : null,
    ...(daemon === "incompatible" ? { recovery: compatibilityRecovery(observed.success ? observed.data.runtime_contract : null, observed.success ? observed.data.daemon.version : null) } : recovery[daemon] ? { recovery: recovery[daemon] } : {}),
  };
}

export async function pluginDaemonDiagnostics(lazyStart = false, timeoutMs = 500, waitForHubMs = 0) {
  const client = new IpcClient({ hello: cliHello, lazyStart, timeoutMs });
  try {
    const deadline = Date.now() + waitForHubMs;
    for (;;) {
      const value = await client.call("daemon.status");
      if (!(value && typeof value === "object" && "runtime_contract" in value && value.runtime_contract === expectedRuntimeContract)) return diagnostics("incompatible", value);
      const hub = "hub" in value ? value.hub : undefined;
      // IPC becomes available before the restarted daemon finishes its first hub handshake.
      // Probe only status; never replay the caller's operation. Offline sends remain queueable.
      if (Date.now() >= deadline || !(hub && typeof hub === "object" && "connected" in hub && hub.connected === false)) return diagnostics("compatible", value);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
    return diagnostics(code === "ENOENT" || code === "ECONNREFUSED" ? "stopped" : "unavailable", undefined, probeFailure(error));
  } finally { client.close(); }
}
/** A hook needs the contract only. Full status schedules unrelated retirement work. */
export async function hookDaemonStatus(): Promise<DaemonState> {
  const client = new IpcClient({ hello: cliHello, lazyStart: false, timeoutMs: 35, retries: 0 });
  try {
    const value = await client.call("daemon.runtime", {}).catch(error => {
      if (error instanceof IpcError && error.diagnostic?.phase === "ipc-request" && (error.code === -32601 || error.code === -32020)) {
        return client.call("daemon.status");
      }
      throw error;
    });
    const observed = ObservedRuntime.safeParse(value);
    return observed.success && observed.data.runtime_contract === expectedRuntimeContract ? "compatible" : "incompatible";
  } catch { return "unavailable"; }
  finally { client.close(); }
}

export async function pluginDaemonStatus(lazyStart = false, timeoutMs = 500, waitForHubMs = 0): Promise<DaemonState> {
  return (await pluginDaemonDiagnostics(lazyStart, timeoutMs, waitForHubMs)).daemon;
}
export async function requirePluginDaemon(): Promise<void> {
  const observed = await pluginDaemonDiagnostics(true, 5000, 1000);
  const state = observed.daemon;
  if (state === "incompatible") throw new RuntimeCompatibilityError(observed.recovery ?? compatibilityRecovery(null, null));
  if (state !== "compatible") throw new Error("Shared daemon unavailable; inspect the private local configuration and daemon log." +
    (observed.probe_failure ? ` Probe failure: ${JSON.stringify(observed.probe_failure)}.` : ""));
}

/** Pure lookup preparation; never replace this with daemon.status diagnostics. */
export async function requirePluginDaemonForLookup(): Promise<void> {
  const client = new IpcClient({ hello: cliHello, lazyStart: false, timeoutMs: 5000, retries: 0 });
  try {
    const observed = ObservedRuntime.safeParse(await client.call("daemon.runtime", {}));
    if (!observed.success || observed.data.runtime_contract !== expectedRuntimeContract) {
      throw new RuntimeCompatibilityError(compatibilityRecovery(
        observed.success ? observed.data.runtime_contract : null,
        observed.success ? observed.data.daemon.version : null));
    }
  } catch (error) {
    if (error instanceof IpcError && error.code === -32020) {
      throw new RuntimeCompatibilityError(compatibilityRecovery(null, null));
    }
    throw error;
  } finally { client.close(); }
}
