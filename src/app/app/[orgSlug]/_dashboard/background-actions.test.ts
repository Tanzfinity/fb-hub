import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";

/**
 * Saving the Overview header background: the real runAction and action, with the workspace,
 * translations and Supabase client faked. They prove the server-side checks (signed-in member,
 * allowed values, own photo folder, no photos in the demo) and that a replaced photo is
 * removed; the database rules themselves are in header_backgrounds_test.sql.
 */

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const FILE = "33333333-3333-4333-8333-333333333333";
const OLD = "44444444-4444-4444-8444-444444444444";

const state = vi.hoisted(() => ({
  anonymous: false,
  rpc: vi.fn(),
  remove: vi.fn(),
  bucket: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("@/core/tenancy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/core/tenancy")>()),
  getWorkspace: async () =>
    ({
      user: { id: USER, email: "a@b.c", aal: "aal1", isAnonymous: state.anonymous },
      organisation: { id: ORG, slug: "oakmere-demo" },
      permissions: new Set(),
      enabledModules: new Set(),
    }) as unknown as Workspace,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: state.rpc,
    storage: {
      from: (bucket: string) => {
        state.bucket(bucket);
        return { remove: state.remove };
      },
    },
  }),
}));

const { saveHeaderBackground } = await import("./background-actions");

beforeEach(() => {
  vi.clearAllMocks();
  state.anonymous = false;
  state.rpc.mockResolvedValue({ data: null, error: null });
  state.remove.mockResolvedValue({ data: [], error: null });
});

describe("saveHeaderBackground", () => {
  it("saves a drawn background for the signed-in person", async () => {
    const result = await saveHeaderBackground({ orgSlug: "oakmere-demo", background: "coast" });
    expect(result).toEqual({ status: "ok" });
    expect(state.rpc).toHaveBeenCalledWith("set_header_background", {
      p_org: ORG,
      p_background: "coast",
      p_photo_path: null,
    });
    expect(state.remove).not.toHaveBeenCalled();
  });

  it("refuses unknown backgrounds and bad slugs before touching the database", async () => {
    expect(
      (await saveHeaderBackground({ orgSlug: "oakmere-demo", background: "sunset" })).status,
    ).toBe("error");
    expect((await saveHeaderBackground({ orgSlug: "../x", background: "tide" })).status).toBe(
      "error",
    );
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("saves the person's own photo and removes the one it replaced", async () => {
    const path = `${ORG}/${USER}/${FILE}.jpg`;
    const old = `${ORG}/${USER}/${OLD}.jpg`;
    state.rpc.mockResolvedValue({ data: old, error: null });
    const result = await saveHeaderBackground({
      orgSlug: "oakmere-demo",
      background: "photo",
      photoPath: path,
    });
    expect(result).toEqual({ status: "ok" });
    expect(state.rpc).toHaveBeenCalledWith("set_header_background", {
      p_org: ORG,
      p_background: "photo",
      p_photo_path: path,
    });
    expect(state.bucket).toHaveBeenCalledWith("header-photos");
    expect(state.remove).toHaveBeenCalledWith([old]);
  });

  it("refuses a photo outside the person's own folder, or without a path", async () => {
    const other = `${ORG}/${OLD}/${FILE}.jpg`;
    for (const photoPath of [other, undefined]) {
      const result = await saveHeaderBackground({
        orgSlug: "oakmere-demo",
        background: "photo",
        photoPath,
      });
      expect(result).toEqual({
        status: "error",
        message: messages.app.dashboard.background.photoFailed,
      });
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("refuses photos in the demo", async () => {
    state.anonymous = true;
    const result = await saveHeaderBackground({
      orgSlug: "oakmere-demo",
      background: "photo",
      photoPath: `${ORG}/${USER}/${FILE}.jpg`,
    });
    expect(result.status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says so when the database refuses, and never removes a path it did not own", async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(await saveHeaderBackground({ orgSlug: "oakmere-demo", background: "tide" })).toEqual({
      status: "error",
      message: messages.app.dashboard.background.saveFailed,
    });
    state.rpc.mockResolvedValueOnce({ data: "someone/else/x.jpg", error: null });
    await saveHeaderBackground({ orgSlug: "oakmere-demo", background: "tide" });
    expect(state.remove).not.toHaveBeenCalled();
  });
});
