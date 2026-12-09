import { beforeEach, describe, expect, it, vi } from "vitest";

// The real runAction needs a request; this stand-in runs the action body with a fake
// workspace and database, and turns ActionError into an error result as the real one does.
const rpc = vi.fn();
const options: unknown[] = [];
let aal = "aal1";

vi.mock("server-only", () => ({}));
vi.mock("@/core/server-action", () => {
  class ActionError extends Error {}
  return {
    ActionError,
    invalidInput: async () => {
      throw new ActionError("invalid");
    },
    throwDbError: async (e: { message: string }) => {
      throw new ActionError(e.message);
    },
    runAction: async (
      _fd: FormData,
      opts: unknown,
      fn: (ctx: unknown) => Promise<Record<string, unknown> | void>,
    ) => {
      options.push(opts);
      try {
        const r = await fn({
          ws: { organisation: { id: "org-1" }, user: { aal } },
          supabase: { rpc },
          t: (k: string) => k,
          base: "/app/x",
        });
        return { status: "success", ...r };
      } catch (e) {
        return { status: "error", message: (e as Error).message };
      }
    },
  };
});

const {
  saveIntegrationSettings,
  setIntegrationStatus,
  setIntegrationCredential,
  deleteIntegrationConnection,
  requestIntegrationSync,
} = await import("./actions");

function form(fields: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "demo");
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: "conn-1", error: null });
  options.length = 0;
  aal = "aal1";
});

describe("saveIntegrationSettings", () => {
  it("needs integrations.manage", async () => {
    await saveIntegrationSettings({}, form({ provider: "mock_pms", config: "{}" }));
    expect(options[0]).toMatchObject({ permissions: ["integrations.manage"] });
  });

  it.each([
    ['{"x-api-key": "s"}'],
    ['{"accesskey": "s"}'],
    ['{"pass": "s"}'],
    ['{"authorization": "Token s"}'],
    ['{"cookie": "s"}'],
    ['{"u": "//u:p@pms.example.test"}'],
    ['{"u": "u:p@pms.example.test"}'],
    ['{"h": "Digest abc"}'],
  ])("refuses %s before calling the database", async (config) => {
    const r = await saveIntegrationSettings({}, form({ provider: "mock_pms", config }));
    expect(r).toMatchObject({ status: "error", message: "errors.secretInSettings" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an unknown provider and settings that are not JSON", async () => {
    expect(
      await saveIntegrationSettings({}, form({ provider: "nope_provider", config: "{}" })),
    ).toMatchObject({ status: "error", message: "errors.unknownProvider" });
    expect(
      await saveIntegrationSettings({}, form({ provider: "mock_pms", config: "{not json" })),
    ).toMatchObject({ status: "error", message: "invalid" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves harmless settings for the workspace's organisation", async () => {
    const r = await saveIntegrationSettings(
      {},
      form({ provider: "mock_pms", locationId: "", config: "{}" }),
    );
    expect(r).toMatchObject({ status: "success", message: "saved" });
    expect(rpc).toHaveBeenCalledWith("integration_save_connection", {
      p_org: "org-1",
      p_location: null,
      p_provider: "mock_pms",
      p_config: { simulate: "none" },
    });
  });
});

const CONN = "33333333-3333-4333-8333-333333333333";

describe("connection controls", () => {
  it("all need integrations.manage and a valid connection id", async () => {
    for (const action of [
      setIntegrationStatus,
      setIntegrationCredential,
      deleteIntegrationConnection,
      requestIntegrationSync,
    ]) {
      options.length = 0;
      const r = await action({}, form({ connectionId: "not-a-uuid", status: "active" }));
      expect(options[0]).toMatchObject({ permissions: ["integrations.manage"] });
      expect(r).toMatchObject({ status: "error", message: "invalid" });
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("pauses and resumes; only on or off", async () => {
    await setIntegrationStatus({}, form({ connectionId: CONN, status: "disabled" }));
    expect(rpc).toHaveBeenCalledWith("integration_set_status", {
      p_connection: CONN,
      p_status: "disabled",
    });
    const r = await setIntegrationStatus({}, form({ connectionId: CONN, status: "configured" }));
    expect(r).toMatchObject({ status: "error", message: "invalid" });
  });

  it("explains a provider that is switched off", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "x", hint: "integration_provider_off" },
    });
    const r = await setIntegrationStatus({}, form({ connectionId: CONN, status: "active" }));
    expect(r).toMatchObject({ status: "error", message: "errors.providerOff" });
  });

  it("explains that integrations are switched off when Sync now is refused for that", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "x", hint: "integration_platform_off" },
    });
    const r = await requestIntegrationSync({}, form({ connectionId: CONN }));
    expect(r).toMatchObject({ status: "error", message: "errors.platformOff" });
  });

  it("asks for two-step sign-in before storing a credential, without calling the database", async () => {
    const r = await setIntegrationCredential({}, form({ connectionId: CONN, credential: "s3" }));
    expect(r).toMatchObject({ status: "error", message: "errors.needsMfa" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("stores a credential with two-step sign-in, and turns the database's refusal into the same message", async () => {
    aal = "aal2";
    const ok = await setIntegrationCredential({}, form({ connectionId: CONN, credential: "s3" }));
    expect(ok).toMatchObject({ status: "success", message: "credentialSaved" });
    expect(rpc).toHaveBeenCalledWith("integration_set_credential", {
      p_connection: CONN,
      p_secret: "s3",
    });
    // the session's level changed between the page and the database call
    rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Sign in with two-step" },
    });
    const refused = await setIntegrationCredential(
      {},
      form({ connectionId: CONN, credential: "s3" }),
    );
    expect(refused).toMatchObject({ status: "error", message: "errors.needsMfa" });
    // never echoes the credential
    expect(JSON.stringify(refused)).not.toContain("s3");
  });

  it("refuses an empty credential", async () => {
    aal = "aal2";
    const r = await setIntegrationCredential({}, form({ connectionId: CONN, credential: "" }));
    expect(r).toMatchObject({ status: "error", message: "invalid" });
  });

  it("needs two-step sign-in to delete", async () => {
    expect(await deleteIntegrationConnection({}, form({ connectionId: CONN }))).toMatchObject({
      status: "error",
      message: "errors.needsMfa",
    });
    expect(rpc).not.toHaveBeenCalled();
    aal = "aal2";
    expect(await deleteIntegrationConnection({}, form({ connectionId: CONN }))).toMatchObject({
      status: "success",
      message: "deleted",
    });
    expect(rpc).toHaveBeenCalledWith("integration_delete_connection", { p_connection: CONN });
  });

  it("queues a sync (the database puts it on the job queue) and explains the rate limit", async () => {
    const ok = await requestIntegrationSync({}, form({ connectionId: CONN }));
    expect(ok).toMatchObject({ status: "success", message: "syncQueued" });
    expect(rpc).toHaveBeenCalledWith("integration_request_sync", { p_connection: CONN });
    rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "x", hint: "integration_rate_limited" },
    });
    expect(await requestIntegrationSync({}, form({ connectionId: CONN }))).toMatchObject({
      status: "error",
      message: "errors.rateLimited",
    });
  });
});
