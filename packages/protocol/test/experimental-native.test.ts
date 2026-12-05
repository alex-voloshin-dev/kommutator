import { expect, it } from "vitest";
import { IpcHello, RUNTIME_CONTRACT } from "../dist/hello.js";
import { Methods, Session, Vendor } from "../dist/index.js";
import { NATIVE_CANDIDATE, FreshNativeHostId, NativeCandidateHello, NativeFailure, NativeOperationOwner,
  NativeProfileDescriptor, NativePublicSession, SharedSourceCatalogIdentity, SharedSourceChallenge,
  SharedSourceHello, SharedSourceProof, serializeSharedSourceChallenge } from "../dist/experimental-native.js";

const profile = "11111111-1111-4111-8111-111111111111";
const source = "22222222-2222-4222-8222-222222222222";
const connection = "33333333-3333-4333-8333-333333333333";
const boot = "44444444-4444-4444-8444-444444444444";
const hello = { client: "shared-source", protocol_version: 1, runtime_contract: 5, pid: 123,
  profile_id: profile, source_id: source };
const challenge = { format: "kommutator-shared-source-v1", nonce: "ab".repeat(32), connection_id: connection,
  daemon_boot_id: boot, profile_id: profile, source_id: source, grant_epoch: 1, source_revision: 2,
  peer_pid: 123, peer_birth: "windows-filetime-v1:134000000000000001" };
const shared = { host: "workstation", name: "shared-claude-desktop", vendor: "other",
  project_key: "github.com/example/project", identity_scope: "shared-source", source_kind: "claude-desktop",
  capability: "none", wake: "off" };

it("keeps active hello, vendor and method contracts unchanged and refuses shared admission", () => {
  expect(RUNTIME_CONTRACT).toBe(4);
  expect(NATIVE_CANDIDATE).toEqual({ runtimeContract: 5, daemonSchema: 7, hubSchema: 9 });
  expect(Vendor.options).toEqual(["claude-code", "codex", "chatgpt-work", "other"]);
  for (const schema of [IpcHello, Methods["ipc.hello"]]) expect(schema.safeParse(hello).success).toBe(false);
  for (const client of ["shim", "hook", "cli"]) {
    const old = { client, protocol_version: 1, runtime_contract: 4, pid: 123 };
    expect(IpcHello.parse({ ...old, future_field: true })).toEqual(old);
    expect(Methods["ipc.hello"].parse(old)).toEqual(old);
  }
});

it("rejects mixed CLI/shared authority and old runtime in the candidate branch", () => {
  expect(NativeCandidateHello.parse(hello)).toEqual(hello);
  for (const patch of [{ runtime_contract: 4 }, { pid: 0 }, { pid: 2 ** 31 }, { vendor: "other" },
    { vendor_session_id: "chat" }, { owner_generation: 1 }, { endpoint: "socket" }, { token: "not-a-grant" },
    { project_key: "project" }, { wake: "on" }, { client_info: { name: "Claude" } }]) {
    expect(SharedSourceHello.safeParse({ ...hello, ...patch }).success).toBe(false);
  }
  for (const client of ["shim", "hook", "cli"]) {
    expect(NativeCandidateHello.safeParse({ client, protocol_version: 1, runtime_contract: 5, pid: 123,
      source_id: source, profile_id: profile }).success).toBe(false);
  }
});

it("defines exact canonical UTF-8 challenge input independent of object property order", () => {
  const expected = `["kommutator-shared-source-v1","${"ab".repeat(32)}","${connection}","${boot}","${profile}","${source}",1,2,123,"windows-filetime-v1:134000000000000001"]`;
  expect(serializeSharedSourceChallenge(challenge)).toBe(expected);
  expect(serializeSharedSourceChallenge(Object.fromEntries(Object.entries(challenge).reverse()))).toBe(expected);
  for (const field of ["nonce", "connection_id", "daemon_boot_id", "profile_id", "source_id", "grant_epoch",
    "source_revision", "peer_pid", "peer_birth"]) {
    const altered = { ...challenge, [field]: typeof challenge[field as keyof typeof challenge] === "number" ? 3
      : field === "nonce" ? "cd".repeat(32) : field.endsWith("_id") ? "55555555-5555-4555-8555-555555555555" : "different" };
    expect(serializeSharedSourceChallenge(altered)).not.toBe(expected);
  }
});

it("rejects noncanonical or unbounded challenge/proof input before serialization", () => {
  for (const patch of [{ nonce: "AB".repeat(32) }, { nonce: "ab".repeat(33) }, { grant_epoch: 0 },
    { source_revision: Number.MAX_SAFE_INTEGER + 1 }, { peer_pid: -1 }, { peer_birth: "x".repeat(257) },
    { peer_birth: "x\n" }, { grant_key: "not-public" }, { format: "unversioned" }]) {
    expect(SharedSourceChallenge.safeParse({ ...challenge, ...patch }).success).toBe(false);
    expect(() => serializeSharedSourceChallenge({ ...challenge, ...patch })).toThrow();
  }
  expect(SharedSourceProof.parse({ nonce: challenge.nonce, proof: "cd".repeat(32) })).toBeDefined();
  expect(SharedSourceProof.safeParse({ nonce: challenge.nonce, proof: "cd".repeat(32), key: "forbidden" }).success).toBe(false);
});

it("preserves stable source ownership without accepting transient process or grant facts", () => {
  const owner = { kind: "shared-source-v1", profile_id: profile, source_id: source, session_id: "hub-session" };
  expect(NativeOperationOwner.parse(owner)).toEqual(owner);
  for (const patch of [{ peer_pid: 12 }, { grant_epoch: 3 }, { facts: "legacy" }, { session_id: undefined }]) {
    expect(NativeOperationOwner.safeParse({ ...owner, ...patch }).success).toBe(false);
  }
  const legacy = { kind: "conversation-v1", facts: '["key","codex",null,42,"birth",null,0]', session_id: "hub-session" };
  expect(NativeOperationOwner.parse(legacy)).toEqual(legacy);
  expect(NativeOperationOwner.safeParse({ ...legacy, source_id: source }).success).toBe(false);
});

it("enforces visible shared scope while retaining legacy Session parse compatibility", () => {
  const parsed = NativePublicSession.parse(shared);
  expect(parsed).toMatchObject({ identity_scope: "shared-source", source_kind: "claude-desktop", name: "shared-claude-desktop" });
  expect(Session.parse(parsed)).toMatchObject({ vendor: "other", name: "shared-claude-desktop", wake: "off" });
  for (const patch of [{ name: "claude-desktop" }, { name: "shared-" }, { vendor: "claude-code" },
    { vendor_session_id: "chat" }, { cwd: "/chat" }, { wake: "on" }, { capability: "hook" },
    { source_kind: "codex" }, { project_key: "" }, { identity_scope: "session" }]) {
    expect(NativePublicSession.safeParse({ ...shared, ...patch }).success).toBe(false);
  }
  expect(NativePublicSession.safeParse({ host: "host", name: "agent", vendor: "codex", identity_scope: "session" }).success).toBe(true);
});

it("validates bounded catalog identity and private environment descriptor without treating them as grants", () => {
  const identity = { format: "shared-source-v1", profile_id: profile, source_id: source, project_key: "project",
    state: "prepared", source_revision: 1, grant_epoch: 1 };
  expect(SharedSourceCatalogIdentity.parse(identity)).toEqual(identity);
  expect(SharedSourceCatalogIdentity.safeParse({ ...identity, grant_key: "forbidden" }).success).toBe(false);
  const descriptor = { format: "native-profile-v1", profile_id: profile, platform: "win32", environment: "windows",
    principal: "S-1-5-21-123", directory_identity: "volume:file", host: `workstation-${"ab".repeat(16)}` };
  expect(NativeProfileDescriptor.parse(descriptor)).toEqual(descriptor);
  expect(NativeProfileDescriptor.safeParse({ ...descriptor, environment: "wsl" }).success).toBe(false);
  expect(NativeProfileDescriptor.parse({ ...descriptor, host: "workstation" }).host).toBe("workstation");
  expect(NativeFailure.safeParse({ category: "shared-grant-invalid", message: "untrusted remote text" }).success).toBe(false);
});


it("preserves migrated POSIX host identity while restricting fresh initialization IDs", () => {
  const migrated = { format: "native-profile-v1", profile_id: profile, platform: "linux", environment: "wsl",
    principal: "1000", directory_identity: "device:inode", host: "wsl-workstation" };
  expect(NativeProfileDescriptor.parse(migrated)).toEqual(migrated);
  expect(FreshNativeHostId.safeParse(migrated.host).success).toBe(false);
  const fresh = `workstation-${"ab".repeat(16)}`;
  expect(FreshNativeHostId.parse(fresh)).toBe(fresh);
  expect(FreshNativeHostId.parse(`${"a".repeat(30)}-${"ab".repeat(16)}`)).toBeDefined();
  for (const host of ["", "workstation", `workstation-${"a".repeat(31)}`, `workstation-${"a".repeat(33)}`,
    `${"a".repeat(31)}-${"ab".repeat(16)}`, `workstation-${"z".repeat(32)}`]) {
    expect(FreshNativeHostId.safeParse(host).success).toBe(false);
  }
});

it("retains the full conversation hello without admitting shared fields or another protocol", () => {
  const conversation = { client: "hook", protocol_version: 1, runtime_contract: 5, pid: 123, ppid: 122,
    cwd: "/project", project_key: "project", vendor: "claude-code", vendor_session_id: "conversation",
    owner_generation: 2, client_info: { name: "Claude", version: "test" }, endpoint: "socket",
    token: "synthetic-delivery-fact", permission_mode: "default", inbound_policy: "hold" };
  expect(NativeCandidateHello.parse(conversation)).toEqual(conversation);
  expect(IpcHello.parse({ ...conversation, runtime_contract: 4 })).toEqual({ ...conversation, runtime_contract: 4 });
  for (const patch of [{ profile_id: profile }, { source_id: source }, { protocol_version: 2 },
    { client: "shared-source" }, { pid: "123" }, { ppid: 2 ** 31 }]) {
    expect(NativeCandidateHello.safeParse({ ...conversation, ...patch }).success).toBe(false);
  }
});

it("bounds challenge numbers and rejects noncanonical proof encodings without coercion", () => {
  const boundary = { ...challenge, grant_epoch: Number.MAX_SAFE_INTEGER, source_revision: Number.MAX_SAFE_INTEGER,
    peer_pid: 2 ** 31 - 1, peer_birth: "x".repeat(256) };
  expect(SharedSourceChallenge.parse(boundary)).toEqual(boundary);
  for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, "1", null]) {
    for (const field of ["grant_epoch", "source_revision"]) {
      expect(SharedSourceChallenge.safeParse({ ...challenge, [field]: value }).success).toBe(false);
    }
  }
  for (const peer_pid of [0, 2 ** 31, 1.5, "123", NaN]) {
    expect(SharedSourceChallenge.safeParse({ ...challenge, peer_pid }).success).toBe(false);
  }
  for (const digest of ["ab".repeat(31), "ab".repeat(33), "AB".repeat(32), `${challenge.nonce}\n`,
    `${challenge.nonce}\r\n`, ` ${challenge.nonce}`, `${challenge.nonce}\0`, "gh".repeat(32)]) {
    expect(SharedSourceProof.safeParse({ nonce: digest, proof: challenge.nonce }).success).toBe(false);
    expect(SharedSourceProof.safeParse({ nonce: challenge.nonce, proof: digest }).success).toBe(false);
  }
  const lower = "a1111111-1111-4111-8111-111111111111";
  expect(SharedSourceHello.safeParse({ ...hello, profile_id: lower }).success).toBe(true);
  for (const profile_id of [lower.toUpperCase(), `${lower}\n`, "", `${lower}extra`]) {
    expect(SharedSourceHello.safeParse({ ...hello, profile_id }).success).toBe(false);
  }
  const quotedBirth = 'opaque:"quoted"\\component-世';
  expect(JSON.parse(serializeSharedSourceChallenge({ ...challenge, peer_birth: quotedBirth }))[9]).toBe(quotedBirth);
});

it("requires shared scope and pull-only facts instead of inheriting conversation defaults", () => {
  for (const field of ["identity_scope", "source_kind", "project_key", "wake", "capability"]) {
    const incomplete = Object.fromEntries(Object.entries(shared).filter(([key]) => key !== field));
    expect(NativePublicSession.safeParse(incomplete).success).toBe(false);
  }
  expect(NativePublicSession.safeParse({ ...shared, grant_key: "synthetic-forbidden-field" }).success).toBe(false);
  const conversation = { host: "host", name: "agent", vendor: "codex", identity_scope: "session" };
  expect(NativePublicSession.parse(conversation)).toMatchObject({ wake: "on", capability: "none" });
  expect(NativePublicSession.safeParse({ ...conversation, source_kind: "claude-desktop" }).success).toBe(false);
});

it("keeps Windows, macOS, Linux and WSL descriptors distinct and bounds explicit projects", () => {
  const descriptor = { format: "native-profile-v1", profile_id: profile, principal: "test-principal",
    directory_identity: "test-directory", host: "existing-host" };
  for (const platform of ["win32", "darwin", "linux"]) {
    for (const environment of ["windows", "macos", "linux", "wsl"]) {
      const compatible = platform === "win32" ? environment === "windows"
        : platform === "darwin" ? environment === "macos" : environment === "linux" || environment === "wsl";
      expect(NativeProfileDescriptor.safeParse({ ...descriptor, platform, environment }).success).toBe(compatible);
    }
  }
  const identity = { format: "shared-source-v1", profile_id: profile, source_id: source,
    state: "enabled", source_revision: 1, grant_epoch: 1, project_key: "p".repeat(300) };
  expect(SharedSourceCatalogIdentity.parse(identity).project_key).toHaveLength(300);
  for (const project_key of ["", " ", " leading", "trailing ", "line\nbreak", "p".repeat(301)]) {
    expect(SharedSourceCatalogIdentity.safeParse({ ...identity, project_key }).success).toBe(false);
    expect(NativePublicSession.safeParse({ ...shared, project_key }).success).toBe(false);
  }
});
