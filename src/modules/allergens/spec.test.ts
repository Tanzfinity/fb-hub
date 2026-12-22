import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** Removing or replacing a spec sheet also deletes the old file, and only once the record is saved. */
const ID = "11111111-1111-4111-8111-111111111111";
const OLD = `org-a/${ID}/aaaa.pdf`;
const NEW = `org-a/${ID}/bbbb.pdf`;
const s = vi.hoisted(() => ({
  spec: null as string | null,
  found: true,
  raced: false,
  removed: 1,
  readError: null as object | null,
  updateError: null as object | null,
  removeError: null as object | null,
  calls: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "https://example.test" } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-a", slug: "acme" },
    user: { id: "user-1" },
    permissions: new Set(["allergens.manage"]),
    enabledModules: new Set(["allergens"]),
  }),
  can: () => true,
  requirePermission: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      let result = () => ({
        data: s.found ? { spec_path: s.spec } : null,
        error: s.readError,
      });
      const q = {
        select: () => q,
        eq: (col: string, v: unknown) => (col === "spec_path" && s.calls.push(`if still ${v}`), q),
        is: (col: string, v: unknown) => (s.calls.push(`if still ${v}`), q),
        maybeSingle: async () => result(),
        update: (row: { spec_path: string | null }) => {
          result = () => {
            s.calls.push(`save ${row.spec_path}`);
            return { data: s.raced ? [] : [{ id: ID }], error: s.updateError } as never;
          };
          return q;
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok),
      };
      return q;
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          s.calls.push(`delete ${bucket} ${paths}`);
          return { data: Array(s.removed).fill({}), error: s.removeError };
        },
      }),
    },
  }),
}));

const { setIngredientSpec } = await import("./actions");
const set = (specPath: string) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", ingredientId: ID, specPath }))
    fd.set(k, v);
  return setIngredientSpec({}, fd);
};

describe("setIngredientSpec", () => {
  beforeEach(() => {
    Object.assign(s, {
      spec: OLD,
      found: true,
      raced: false,
      removed: 1,
      readError: null,
      updateError: null,
      removeError: null,
      calls: [],
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("deletes the file after taking the sheet off the ingredient", async () => {
    expect((await set("")).status).not.toBe("error");
    expect(s.calls).toEqual([`if still ${OLD}`, "save null", `delete allergen-specs ${OLD}`]);
  });
  it("deletes the old file when a new sheet replaces it", async () => {
    await set(NEW);
    expect(s.calls).toEqual([`if still ${OLD}`, `save ${NEW}`, `delete allergen-specs ${OLD}`]);
  });
  it("deletes nothing for a first sheet, or when the sheet has not changed", async () => {
    s.spec = null;
    await set(NEW);
    s.spec = NEW;
    await set(NEW);
    expect(s.calls).toEqual(["if still null", `save ${NEW}`, `if still ${NEW}`, `save ${NEW}`]);
  });
  it("keeps the file when the record cannot be saved", async () => {
    s.updateError = { code: "42501", message: "no" };
    expect((await set("")).status).toBe("error");
    expect(s.calls).toEqual([`if still ${OLD}`, "save null"]);
  });
  it("changes nothing when the ingredient cannot be read or is not there", async () => {
    s.readError = { code: "57014", message: "timeout" };
    expect((await set("")).status).toBe("error");
    s.readError = null;
    s.found = false;
    expect((await set("")).status).toBe("error");
    expect(s.calls).toEqual([]);
  });
  it("never deletes a file outside the ingredient's own folder", async () => {
    s.spec = "org-b/other/cccc.pdf";
    await set("");
    expect(s.calls).toEqual(["if still org-b/other/cccc.pdf", "save null"]);
  });
  it("says so, and deletes nothing, when someone changed the sheet at the same moment", async () => {
    s.raced = true;
    const result = await set(NEW);
    expect(result).toMatchObject({ status: "error", message: expect.stringMatching(/changed/) });
    expect(s.calls).toEqual([`if still ${OLD}`, `save ${NEW}`]);
  });
  it("logs a clean-up that storage quietly refused", async () => {
    s.removed = 0;
    expect((await set("")).status).not.toBe("error");
    expect(console.error).toHaveBeenCalledWith("[allergens] spec sheet clean-up failed");
  });
  it("still reports the change as saved when only the file clean-up fails", async () => {
    s.removeError = { message: "storage down" };
    expect((await set("")).status).not.toBe("error");
  });
});
