import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

/** A procedure draft is saved in one step, from the version its page showed. */
const state = vi.hoisted(() => ({ rpc: vi.fn(), version: {} as object, inserted: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-1", slug: "acme" },
    enabledModules: new Set(["sop_library"]),
  }),
  requirePermission: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: state.rpc,
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        insert: (row: unknown) => (state.inserted(table, row), q),
        maybeSingle: async () => ({
          data: table === "sop_versions" ? state.version : null,
          error: null,
        }),
        single: async () => ({ data: { id: "c1" }, error: null }),
      };
      return q;
    },
  }),
}));

const { saveSopDraft } = await import("./actions");
const opened = "2026-12-29T09:00:00.123456+00:00";
const form = (seen: string | null) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({
    orgSlug: "acme",
    versionId: "11111111-1111-4111-8111-111111111111",
    title: "Fire drill",
    body: "Leave by the back door.",
    newCategory: "Safety",
    then: "submit",
    ...(seen ? { seen } : {}),
  }))
    fd.set(k, v);
  return fd;
};

beforeEach(() => {
  state.rpc.mockReset().mockResolvedValue({ data: "doc-1", error: null });
  state.inserted.mockReset();
  state.version = { status: "draft", updated_at: opened };
});

describe("saveSopDraft", () => {
  it("saves and sends for review in one call, with what the page showed", async () => {
    expect((await saveSopDraft({}, form(opened))).status).toBe("success");
    expect(state.rpc.mock.calls).toHaveLength(1);
    expect(state.rpc.mock.calls[0]).toMatchObject([
      "sop_save_draft",
      { p_seen: opened, p_title: "Fire drill", p_category: "c1", p_submit: true },
    ]);
  });

  it.each([null, "2026-12-29T08:00:00+00:00"])(
    "adds no category for a save from an older page (%s)",
    async (seen) => {
      state.rpc.mockResolvedValue({ error: { code: "P0001", message: "Priya Shah changed this" } });
      expect(await saveSopDraft({}, form(seen))).toMatchObject({
        status: "error",
        message: "Priya Shah changed this",
      });
      expect(state.rpc.mock.calls[0][1].p_seen).toBe(seen);
      expect(state.inserted).not.toHaveBeenCalled();
    },
  );
});
