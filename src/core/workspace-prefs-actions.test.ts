import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** The real runAction and actions, with the workspace, translations and Supabase faked. */
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  eqs: [] as [string, unknown][],
  deleteError: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("./tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-1", slug: "acme" },
    membershipId: "mem-1",
    permissions: new Set(),
    enabledModules: new Set(),
  }),
  requirePermission: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: state.rpc,
    from: () => {
      const q = {
        delete: () => q,
        eq: (col: string, value: unknown) => {
          state.eqs.push([col, value]);
          return state.eqs.length >= 2 ? Promise.resolve({ error: state.deleteError }) : q;
        },
      };
      return q;
    },
  }),
}));

const { savePreference, resetPreference } = await import("./workspace-prefs-actions");

beforeEach(() => {
  state.rpc.mockReset().mockResolvedValue({ error: null });
  state.eqs = [];
  state.deleteError = null;
});

describe("savePreference", () => {
  it("saves the person's own preference through save_my_preference", async () => {
    const res = await savePreference({
      orgSlug: "acme",
      surface: "dashboard",
      doc: { order: ["tasks"], hidden: ["briefings"] },
    });
    expect(res.status).toBe("success");
    expect(state.rpc).toHaveBeenCalledWith("save_my_preference", {
      p_org: "org-1",
      p_surface: "dashboard",
      p_doc: { order: ["tasks"], hidden: ["briefings"] },
      p_schema_version: 1,
    });
  });

  it("refuses an unknown surface, extra fields or a document over the size limit", async () => {
    for (const input of [
      { surface: "settings", doc: {} },
      { surface: "dashboard", doc: { permissions: ["org.manage"] } },
      { surface: "dashboard", doc: { order: "tasks" } },
      {
        surface: "dashboard",
        doc: {
          values: Object.fromEntries(
            Array.from({ length: 40 }, (_, i) => [`k${i}`, "x".repeat(500)]),
          ),
        },
      },
    ]) {
      const res = await savePreference({ orgSlug: "acme", ...input });
      expect(res.status).toBe("error");
      expect(res.message).toBe(messages.actions.invalid);
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("reports a database refusal", async () => {
    state.rpc.mockResolvedValue({ error: { code: "42501", message: "no" } });
    const res = await savePreference({ orgSlug: "acme", surface: "dashboard", doc: {} });
    expect(res).toMatchObject({ status: "error", message: messages.actions.forbidden });
  });
});

describe("resetPreference", () => {
  it("deletes only the person's own row for that surface", async () => {
    const res = await resetPreference({ orgSlug: "acme", surface: "phone_tabs" });
    expect(res.status).toBe("success");
    expect(state.eqs).toEqual([
      ["membership_id", "mem-1"],
      ["surface", "phone_tabs"],
    ]);
  });

  it("refuses an unknown surface", async () => {
    const res = await resetPreference({ orgSlug: "acme", surface: "../etc" });
    expect(res.status).toBe("error");
    expect(state.eqs).toEqual([]);
  });
});
