import { beforeEach, describe, expect, it, vi } from "vitest";

// The real runAction needs a request; this stand-in runs the action body with a fake
// workspace and database, and turns ActionError into an error result as the real one does.
const rpc = vi.fn();
const options: unknown[] = [];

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
          ws: { organisation: { id: "org-1" } },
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

const { saveIntegrationSettings } = await import("./actions");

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
