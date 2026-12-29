import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";
import { seenAllergens, seenCrossContact } from "./format";

/** Every save of allergen information says what its page showed; the database refuses it when that changed. */
const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  owned: { data: { id: "x" }, error: null } as object,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "org-1", slug: "acme" },
    enabledModules: new Set(["allergens"]),
  }),
  requirePermission: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => state.owned };
    return { rpc: state.rpc, from: () => q };
  },
}));

const actions = await import("./actions");
const ID = "11111111-1111-4111-8111-111111111111";

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  state.owned = { data: { id: "x" }, error: null };
});

const seen = JSON.stringify({ milk: ["contains", [], null] });
const cases = [
  ["saveIngredientAllergens", { ingredientId: ID }, "allergen_save_ingredient"],
  ["updateIngredient", { ingredientId: ID, name: "Butter" }, "allergen_update_ingredient"],
  ["updateRecipe", { recipeId: ID, name: "Pie" }, "allergen_update_recipe"],
  [
    "saveCrossContact",
    { recipeId: ID, allergenKey: "milk", note: "Same bench" },
    "allergen_write_cross_contact",
  ],
  ["removeCrossContact", { recipeId: ID, allergenKey: "milk" }, "allergen_write_cross_contact"],
  ["saveMenu", { menuId: ID, name: "Lunch" }, "allergen_menu_save"],
] as const;

describe("allergen saves say what the page showed", () => {
  it.each(cases)("%s", async (action, values, fn) => {
    const ok = await actions[action]({}, form({ ...values, seen }));
    expect(ok.status).toBe("success");
    expect(state.rpc.mock.calls[0][0]).toBe(fn);
    expect(state.rpc.mock.calls[0][1].p_seen).toEqual({ milk: ["contains", [], null] });

    // A page from before the check: the database is told so, and says it is out of date.
    await actions[action]({}, form(values));
    expect(state.rpc.mock.calls[1][1].p_seen).toBeNull();

    state.rpc.mockResolvedValue({ error: { code: "P0001", message: "Priya Shah changed this" } });
    expect(await actions[action]({}, form({ ...values, seen }))).toMatchObject({
      status: "error",
      message: "Priya Shah changed this",
    });
  });

  it("a failed ownership read is an error to try again, not a wrong choice", async () => {
    state.owned = { data: null, error: { code: "57014", message: "timeout" } };
    const r = await actions.updateRecipe({}, form({ recipeId: ID, name: "Pie", seen }));
    expect(r.message).toBe(messages.actions.generic);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("writes the shapes the database compares", () => {
    expect(
      JSON.parse(
        seenAllergens([
          { allergen_key: "gluten", status: "contains", kinds: ["wheat"], note: null },
        ]),
      ),
    ).toEqual({ gluten: ["contains", ["wheat"], null] });
    expect(
      JSON.parse(seenCrossContact([{ allergen_key: "fish", kinds: [], note: "Same oil" }])),
    ).toEqual({ fish: [[], "Same oil"] });
  });
});
