import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** saveTemplate with the workspace, translations and Supabase client faked. */
const state = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-1", slug: "acme" },
    enabledModules: new Set(["rota"]),
  }),
  requirePermission: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: state.rpc, from: state.from }),
}));

const { saveTemplate } = await import("./planning-actions");
const LOCATION = "11111111-1111-4111-8111-111111111111";

function save(name = " Summer week ") {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  fd.set("locationId", LOCATION);
  fd.set("week", "2027-03-22");
  fd.set("name", name);
  return saveTemplate({}, fd);
}

beforeEach(() => {
  state.rpc.mockReset();
  state.from.mockReset();
});

describe("saveTemplate", () => {
  it("saves the template and its shifts in one database call", async () => {
    state.rpc.mockResolvedValue({ data: 3, error: null });
    expect(await save()).toMatchObject({
      status: "success",
      message: "Template saved with 3 shifts.",
    });
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("save_rota_template", {
      p_org: "org-1",
      p_location: LOCATION,
      p_week: "2027-03-22",
      p_name: "Summer week",
    });
    expect(state.from).not.toHaveBeenCalled();
  });

  it("says so when the week has no shifts", async () => {
    state.rpc.mockResolvedValue({ data: 0, error: null });
    expect(await save()).toMatchObject({ status: "error", message: messages.rota.nothingToSave });
  });

  it("explains a refusal", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "rls" } });
    expect(await save()).toMatchObject({ status: "error", message: messages.actions.forbidden });
  });

  it("needs a name", async () => {
    expect(await save("  ")).toMatchObject({
      status: "error",
      message: messages.rota.errors.templateName,
    });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
