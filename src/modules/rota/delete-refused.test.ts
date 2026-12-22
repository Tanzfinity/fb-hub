import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * The database quietly deletes nothing when a template or tag is shared with another department.
 * The screen must say so, never "deleted".
 */
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "00000000-0000-4000-8000-000000000001", slug: "acme" },
    permissions: new Set(["rota.manage"]),
    enabledModules: new Set(["rota"]),
  }),
  requirePermission: () => {},
  can: () => false,
}));

const rows = vi.hoisted(() => ({ gone: [] as { id: string }[] }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const query = {
        delete: () => query,
        eq: () => query,
        select: () => query,
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve(ok({ data: rows.gone, error: null })),
      };
      return query;
    },
  }),
}));

const { deleteTemplate } = await import("./planning-actions");
const { deleteTag } = await import("./tag-actions");

const ID = "00000000-0000-4000-8000-000000000003";
function form(name: string) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  fd.set(name, ID);
  return fd;
}

describe("deleting something another department shares", () => {
  beforeEach(() => {
    rows.gone = [];
  });

  it.each([
    ["template", () => deleteTemplate({}, form("templateId")), /another department/],
    ["tag", () => deleteTag({}, form("tagId")), /other teams/],
  ])("says a %s was not deleted", async (_, run, words) => {
    const refused = await run();
    expect(refused.status).toBe("error");
    expect(refused.message).toMatch(words);
    rows.gone = [{ id: ID }];
    expect((await run()).status).toBe("success");
  });
});
