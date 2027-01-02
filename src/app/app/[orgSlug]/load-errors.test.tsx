import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { getWorkspace } from "@/core/tenancy";
import { FAILED, fakeSupabase, type FakeResult } from "@/test/fake-supabase";

/**
 * A failed database read must never look like "nothing here". Each page runs with its real loaders
 * on a stand-in client whose reads can be made to fail one at a time.
 */
const state = vi.hoisted(() => ({
  client: {} as unknown,
  team: [] as unknown[],
  seesPay: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/app-shell/page-header", () => ({
  PageHeader: ({ title, visual, actions }: Record<string, ReactNode>) => (
    <header>
      <h1>{title}</h1>
      {actions}
      {visual}
    </header>
  ),
}));
vi.mock("@/components/app-shell/section-tabs", () => ({
  AllergenTabs: () => null,
  FoodSafetyTabs: () => null,
  SpaTabs: () => null,
}));
vi.mock("@/components/ui/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ children }: { children: ReactNode }) => <form>{children}</form>,
}));
vi.mock("@/core/tenancy", () => ({
  can: () => true,
  requireModule: () => {},
  requirePermission: () => {},
  getWorkspace: async () => ({
    organisation: { id: "o1", slug: "test", name: "Test" },
    user: { id: "u1", aal: state.seesPay ? "aal2" : "aal1" },
    membershipId: "m-me",
    permissions: new Set(["locations.access_all"]),
    enabledModules: new Set([
      ...["allergens", "food_safety", "incidents", "rota", "time_attendance"],
      ...(state.seesPay ? ["hr_pay"] : []),
    ]),
  }),
}));
vi.mock("@/core/kitchen-boards", () => ({
  kitchenWork: async () => ({ covered: true, failed: false }),
}));
vi.mock("@/core/properties", () => ({
  listMyProperties: async () => [{ id: "l1", name: "Hotel" }],
  getCurrentProperty: async () => ({
    current: { id: "l1", name: "Hotel" },
    properties: [{ id: "l1", name: "Hotel" }],
  }),
}));
vi.mock("@/core/people", () => ({
  listTeam: async () => state.team,
  listFormerPeople: async () => [],
}));
vi.mock("@/lib/site-origin", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.client }));
vi.mock("@/modules/stock/components/dish-costing", () => ({
  showsDishCosting: () => false,
}));
vi.mock("@/modules/food-safety/components/temperature-form", () => ({
  TemperatureForm: () => null,
}));
vi.mock("@/modules/food-safety/components/offline-sync", () => ({ OfflineSync: () => null }));
vi.mock("@/modules/food-safety/components/cleaning-signoff", () => ({
  CleaningSignoff: () => null,
}));
vi.mock("@/modules/food-safety/components/retention-card", () => ({ RetentionCard: () => null }));
vi.mock("@/modules/spa/components/who-does-what", () => ({ WhoDoesWhat: () => "LINKS_FORM" }));
vi.mock("@/modules/spa/components/forms", () => ({
  AssignImportForm: () => null,
  ConsentForm: () => null,
  MoveForm: () => null,
  StatusButtons: () => null,
  TreatmentForm: () => null,
}));
vi.mock("@/modules/spa/components/booking-setup-forms", () => ({
  TreatmentExtrasForm: () => "EXTRAS_FORM",
}));
vi.mock("@/modules/time/components/break-stepper", () => ({ BreakStepper: () => null }));

import { AllergenChangesWidget } from "@/modules/allergens/components/allergen-widget";
import { EventDietaryCheck } from "@/modules/allergens/components/event-dietary-check";
import RequestsPage from "./approvals/requests/page";
import { GET as chartExport } from "./allergens/chart/export/route";
import ChartPage from "./allergens/chart/page";
import CheckPage from "./allergens/check/page";
import DishesPage from "./allergens/dishes/page";
import DishPage from "./allergens/dishes/[recipeId]/page";
import IngredientsPage from "./allergens/ingredients/page";
import IngredientPage from "./allergens/ingredients/[ingredientId]/page";
import LookupPage from "./allergens/page";
import MenusPage from "./allergens/menus/page";
import AllergenSuppliersPage from "./allergens/suppliers/page";
import ClockPage from "./clock/page";
import CleaningPage from "./food-safety/cleaning/page";
import DeliveriesPage from "./food-safety/deliveries/page";
import EquipmentPage from "./food-safety/equipment/page";
import HaccpPage from "./food-safety/haccp/page";
import RecordsPage from "./food-safety/records/page";
import TemperaturesPage from "./food-safety/page";
import { GET as timesheetExport } from "./rota/timesheets/export/route";
import TimesheetsPage from "./rota/timesheets/page";
import SpaAppointmentPage from "./spa/appointments/[id]/page";
import TreatmentsPage from "./spa/treatments/page";
import { ClockFeed } from "@/modules/time/components/clock-feed";

type Results = Record<string, FakeResult>;
type AnyPage = (props: never) => Promise<ReactNode>;

async function html(node: ReactNode) {
  const { prelude } = await prerender(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
  // React separates neighbouring text with comments; drop them so sentences can be matched.
  return (await new Response(prelude).text()).replaceAll("<!-- -->", "").replaceAll("&#x27;", "'");
}
async function render(page: unknown, results: Results, sp = {}, params = {}) {
  state.client = fakeSupabase(results);
  return html(
    await (page as AnyPage)({
      params: Promise.resolve({ orgSlug: "test", ...params }),
      searchParams: Promise.resolve(sp),
    } as never),
  );
}

const RECIPE_ID = "11111111-1111-4111-8111-111111111111";
const m = messages;
const NOW = new Date("2026-12-22T12:00:00Z");
const recipe = {
  id: RECIPE_ID,
  name: "Fish pie",
  category: "Mains",
  is_sub_recipe: false,
  approved_version_id: "v1",
  review_since: null,
  archived_at: null,
};
const version = {
  id: "v1",
  version_no: 1,
  name: "Fish pie",
  category: "Mains",
  allergens: [{ key: "fish", status: "contains", kinds: [], sources: [] }],
  components: [],
  approved_by: "u2",
  approved_by_name: "Head Chef",
  approved_at: "2026-12-01T10:00:00Z",
};
const dishes: Results = {
  allergen_recipes: { data: [recipe] },
  allergen_dish_versions: { data: [version] },
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  state.team = [];
});

describe("allergen lookup", () => {
  it("shows the dish when everything loads, and the empty state when there is none", async () => {
    const ok = await render(LookupPage, dishes);
    expect(ok).toContain("Fish pie");
    expect(ok).not.toContain(m.allergens.loadFailed);
    expect(await render(LookupPage, {})).toContain(m.allergens.lookup.empty);
  });

  it("does not say there are no approved dishes when they fail to load", async () => {
    const out = await render(LookupPage, { allergen_recipes: FAILED });
    expect(out).not.toContain(m.allergens.lookup.empty);
    expect(out).toContain(m.allergens.loadFailed);
  });

  it("says so when the approved versions fail or one is missing", async () => {
    for (const versions of [FAILED, { data: [] }])
      expect(await render(LookupPage, { ...dishes, allergen_dish_versions: versions })).toContain(
        m.allergens.loadFailed,
      );
  });
});

describe("allergy check", () => {
  const sp = { a: "fish" };
  const menu: Results = {
    ...dishes,
    allergen_menus: { data: [{ id: "menu1", name: "Lunch" }] },
    allergen_menu_dishes: { data: [{ menu_id: "menu1", recipe_id: RECIPE_ID }] },
  };

  it("finds the dish when everything loads", async () => {
    const out = await render(CheckPage, dishes, sp);
    expect(out).toContain("Fish pie");
    expect(out).not.toContain(m.allergens.loadFailed);
  });

  it("does not say there are no dishes when they fail to load", async () => {
    const out = await render(CheckPage, { allergen_recipes: FAILED }, sp);
    expect(out).not.toContain(m.allergens.allergyCheck.empty);
    expect(out).toContain(m.allergens.loadFailed);
  });

  it("does not call an approved dish unapproved when its version fails to load", async () => {
    const out = await render(CheckPage, { ...dishes, allergen_dish_versions: FAILED }, sp);
    expect(out).not.toContain(m.allergens.allergyCheck.notApproved);
    expect(out).toContain(m.allergens.loadFailed);
  });

  it("still checks every dish when only the menus fail to load", async () => {
    const out = await render(
      CheckPage,
      { ...menu, allergen_menu_dishes: FAILED },
      {
        ...sp,
        menu: "menu1",
      },
    );
    expect(out).toContain("1 dish checked for fish.");
    expect(out).toContain(m.allergens.menusLoadFailed);
  });

  it("does not offer a menu form that would empty the menu when its dishes fail to load", async () => {
    const out = await render(MenusPage, { ...menu, allergen_recipes: FAILED });
    expect(out).toContain("Lunch");
    expect(out).not.toContain(m.allergens.menus.save);
    expect(out).toContain(m.allergens.loadFailed);
    expect(await render(MenusPage, { allergen_menus: FAILED })).not.toContain(
      m.allergens.menus.empty,
    );
  });

  it("does not say an event has no menus when they fail to load", async () => {
    state.client = fakeSupabase({ ...menu, allergen_menus: FAILED });
    const out = await html(
      await EventDietaryCheck({
        ws: { organisation: { id: "o1", slug: "test" } } as never,
        lines: [{ guest_label: "Guest", guests: 1, requirement: "No fish" }] as never,
        action: "/x",
        menuId: undefined,
        version: null,
      }),
    );
    expect(out).not.toContain(m.allergens.eventCheck.noMenus);
    expect(out).toContain(m.allergens.menusLoadFailed);
  });
});

describe("allergen chart", () => {
  it("says a dish may be missing, and offers no print, when a version fails to load", async () => {
    expect(await render(ChartPage, dishes)).toContain(m.allergens.chart.print);
    for (const failing of ["allergen_recipes", "allergen_dish_versions"]) {
      const out = await render(ChartPage, { ...dishes, [failing]: FAILED });
      expect(out).not.toContain(m.allergens.chart.empty);
      expect(out).toContain(m.allergens.loadFailed);
      expect(out).not.toContain(m.allergens.chart.print);
    }
  });
});

describe("dish allergens", () => {
  const dish: Results = {
    allergen_recipes: { data: recipe },
    allergen_dish_versions: { data: [version] },
    allergen_recipe_items: {
      data: [{ id: "i1", ingredient_id: "g1", sub_recipe_id: null, component: null }],
    },
    allergen_ingredients: { data: [{ id: "g1", name: "Cod", checked_at: "2026-12-01" }] },
    allergen_suggestion: {
      data: [{ allergen_key: "fish", status: "contains", kinds: [], sources: ["Cod"] }],
    },
    // The dish read is a single row; the list of recipes comes from the same table.
  };
  const show = (over: Results = {}, sp: Record<string, string> = { tab: "recipe" }) => {
    const all = { ...dish, ...over };
    const single = fakeSupabase(all);
    const list = fakeSupabase({ ...all, allergen_recipes: { data: [recipe] } });
    let first = true;
    state.client = {
      ...single,
      from: (name: string) => {
        const useSingle = name !== "allergen_recipes" || first;
        if (name === "allergen_recipes") first = false;
        return (useSingle ? single : list).from(name);
      },
    };
    return (DishPage as unknown as AnyPage)({
      params: Promise.resolve({ orgSlug: "test", recipeId: RECIPE_ID }),
      searchParams: Promise.resolve(sp),
    } as never).then(html);
  };

  it("opens on the approved information, and keeps the warning on every tab", async () => {
    const approved = await show({}, {});
    expect(approved).toContain("Approved allergen information (version 1)");
    expect(approved).toContain(m.allergens.contains);
    for (const tab of ["approved", "recipe", "details"])
      expect(await show({}, { tab })).toContain(m.allergens.checkBody);
  });

  it("opens a dish that needs review on the recipe and its approval", async () => {
    const out = await show(
      { allergen_recipes: { data: { ...recipe, review_since: "2026-12-20T10:00:00Z" } } },
      {},
    );
    expect(out).toContain(m.allergens.dish.needsReviewTitle);
    expect(out).toContain(m.allergens.approval.approve);
  });

  it("puts the whole recipe, the suggestion and the approval on one tab, in that order", async () => {
    const out = await show();
    const at = [
      m.allergens.dish.linesHeading,
      m.allergens.dish.crossHeading,
      m.allergens.dish.suggestionHeading,
      m.allergens.approval.heading,
      m.allergens.approval.confirm,
    ].map((x) => out.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const name of ["item", "component", "allergenKey", "kinds", "expected", "confirm"])
      expect(out).toContain(`name="${name}"`);
  });

  it("offers approval when everything loads", async () => {
    const out = await show();
    expect(out).toContain(m.allergens.approval.approve);
    expect(out).toContain(m.allergens.dish.noCross);
    expect(out).not.toContain(m.allergens.detailsLoadFailed);
  });

  it("does not say an approved dish is not approved when its versions fail to load", async () => {
    const out = await show({ allergen_dish_versions: FAILED });
    expect(out).not.toContain(m.allergens.dish.notApprovedTitle);
    expect(out).toContain(m.allergens.loadFailed);
    expect(out).toContain("Cod");
  });

  it("shows the load error, not Page not found, when the dish fails to load", async () => {
    expect(await show({ allergen_recipes: FAILED })).toContain(m.allergens.loadFailed);
  });

  it("is still Page not found when there is no such dish", async () => {
    await expect(show({ allergen_recipes: { data: null } })).rejects.toThrow("NOT_FOUND");
  });

  it("does not say there is no cross-contact, or offer approval, when that read fails", async () => {
    const out = await show({ allergen_recipe_cross_contact: FAILED });
    expect(out).not.toContain(m.allergens.dish.noCross);
    expect(out).not.toContain(m.allergens.approval.approve);
    expect(out).toContain(m.allergens.approval.loadFailed);
  });

  it("does not offer approval when the lines or the suggestion fail to load", async () => {
    const lines = await show({ allergen_recipe_items: FAILED });
    expect(lines).not.toContain(m.allergens.dish.noLines);
    expect(lines).toContain(m.allergens.approval.loadFailed);
    const suggestion = await show({ allergen_suggestion: FAILED });
    expect(suggestion).not.toContain(m.allergens.approval.approve);
    expect(suggestion).not.toContain(m.allergens.statuses.not_checked);
  });
});

const log = {
  id: "t1",
  equipment_id: "e1",
  reading_c: 9,
  min_c: 0,
  max_c: 5,
  in_range: false,
  recorded_by: "u2",
  recorded_at: "2026-12-22T08:00:00Z",
  photo_path: null,
};
const fridge = { id: "e1", name: "Fridge 1", kind: "fridge", min_c: 0, max_c: 5 };

describe("ingredient set-up", () => {
  const ingredient: Results = {
    allergen_ingredients: { data: { id: RECIPE_ID, name: "Flour", supplier_id: "s1" } },
    allergen_suppliers: { data: [{ id: "s1", name: "Mill" }] },
    allergen_ingredient_allergens: {
      data: [{ allergen_key: "fish", status: "contains", kinds: [], note: null }],
    },
  };
  const show = (over: Results = {}) =>
    render(IngredientPage, { ...ingredient, ...over }, {}, { ingredientId: RECIPE_ID });

  it("offers both forms when everything loads", async () => {
    const out = await show();
    expect(out).toContain(m.allergens.ingredient.saveAllergens);
    expect(out).toContain('name="supplierId"');
    expect(out).not.toContain(m.allergens.loadFailed);
  });

  it("offers no form that would wipe the allergens when they fail to load", async () => {
    const out = await show({ allergen_ingredient_allergens: FAILED });
    expect(out).toContain(m.allergens.loadFailed);
    expect(out).not.toContain(m.allergens.ingredient.saveAllergens);
    expect(out).not.toContain('name="status_fish"');
  });

  it("offers no form that would clear the supplier when suppliers fail to load", async () => {
    const out = await show({ allergen_suppliers: FAILED });
    expect(out).toContain(m.allergens.loadFailed);
    expect(out).not.toContain('name="supplierId"');
  });

  it("does not say the ingredient is not used when that read fails", async () => {
    const out = await show({ allergen_recipe_items: FAILED });
    expect(out).toContain(m.allergens.loadFailed);
    expect(out).not.toContain(m.allergens.ingredient.notUsed);
  });
});

describe("allergen set-up lists", () => {
  const mill = { id: "s1", name: "Mill", contact: null, notes: null };
  const flour = { id: "g1", name: "Flour", supplier_id: "s1", product_code: "F1" };

  it("lists dishes, and says there are none only when the read works", async () => {
    expect(await render(DishesPage, { allergen_recipes: { data: [recipe] } })).toContain(
      "Fish pie",
    );
    const none = await render(DishesPage, {});
    expect(none).toContain(m.allergens.dishes.empty);
    expect(none).not.toContain(m.allergens.loadFailed);
    const out = await render(DishesPage, { allergen_recipes: FAILED });
    expect(out).not.toContain(m.allergens.dishes.empty);
    expect(out).toContain(m.allergens.loadFailed);
  });

  it("opens the add forms from the button, with the fields they always sent", async () => {
    const forms: [unknown, string, string[]][] = [
      [DishesPage, "dish", ["name", "category", "isSubRecipe"]],
      [IngredientsPage, "ingredient", ["name", "supplierId", "productCode", "source"]],
      [MenusPage, "menu", ["menuId", "name"]],
      [AllergenSuppliersPage, "supplier", ["name", "contact", "notes"]],
    ];
    for (const [page, key, fields] of forms) {
      const closed = await render(page, {});
      expect(closed).toContain(`?new=${key}#new-${key}`);
      expect(closed).not.toContain('name="name"');
      const open = await render(page, {}, { new: key });
      for (const field of ["orgSlug", ...fields]) expect(open).toContain(`name="${field}"`);
    }
  });

  it("filters dishes and sub-recipes by the address", async () => {
    const data = [recipe, { ...recipe, id: "r2", name: "Tartare sauce", is_sub_recipe: true }];
    const both = await render(DishesPage, { allergen_recipes: { data } });
    expect(both).toContain("Fish pie");
    expect(both).toContain("Tartare sauce");
    const subs = await render(DishesPage, { allergen_recipes: { data } }, { type: "subs" });
    expect(subs).not.toContain("Fish pie");
    expect(subs).toContain(m.allergens.dishes.subsDescription);
  });

  it("lists suppliers, and says there are none only when the read works", async () => {
    expect(await render(AllergenSuppliersPage, { allergen_suppliers: { data: [mill] } })).toContain(
      "Mill",
    );
    const none = await render(AllergenSuppliersPage, {});
    expect(none).toContain(m.allergens.suppliers.empty);
    expect(none).not.toContain(m.allergens.detailsLoadFailed);
    const out = await render(AllergenSuppliersPage, { allergen_suppliers: FAILED });
    expect(out).not.toContain(m.allergens.suppliers.empty);
    expect(out).toContain(m.allergens.detailsLoadFailed);
  });

  it("lists ingredients, and says there are none only when the read works", async () => {
    const ok = await render(IngredientsPage, {
      allergen_ingredients: { data: [flour] },
      allergen_suppliers: { data: [mill] },
    });
    expect(ok).toContain("Mill · F1");
    const none = await render(IngredientsPage, {});
    expect(none).toContain(m.allergens.ingredients.empty);
    expect(none).not.toContain(m.allergens.loadFailed);
    const out = await render(IngredientsPage, { allergen_ingredients: FAILED });
    expect(out).not.toContain(m.allergens.ingredients.empty);
    expect(out).toContain(m.allergens.loadFailed);
  });

  it("keeps the ingredients but says the suppliers are missing when only those fail", async () => {
    const out = await render(
      IngredientsPage,
      {
        allergen_ingredients: { data: [flour] },
        allergen_suppliers: FAILED,
      },
      { new: "ingredient" },
    );
    expect(out).toContain("Flour");
    expect(out).toContain(`${m.allergens.ingredients.supplierNotLoaded} · F1`);
    expect(out).toContain(m.allergens.ingredients.suppliersLoadFailed);
    expect(out).not.toContain('name="productCode"');
    expect(out).not.toContain('name="supplierId"');
  });

  it("shows the load error, not Page not found, when an ingredient fails to load", async () => {
    const params = { ingredientId: RECIPE_ID };
    expect(await render(IngredientPage, { allergen_ingredients: FAILED }, {}, params)).toContain(
      m.allergens.loadFailed,
    );
    await expect(render(IngredientPage, {}, {}, params)).rejects.toThrow("NOT_FOUND");
  });

  it("does not say there is no specification sheet when its link fails", async () => {
    const show = (spec_path: string | null) =>
      render(
        IngredientPage,
        { allergen_ingredients: { data: { id: RECIPE_ID, name: "Flour", spec_path } } },
        {},
        { ingredientId: RECIPE_ID },
      );
    expect(await show(null)).toContain(m.allergens.ingredient.noSpec);
    const out = await show("o1/spec.pdf");
    expect(out).not.toContain(m.allergens.ingredient.noSpec);
    expect(out).toContain(m.allergens.ingredient.specLoadFailed);
  });
});

describe("allergen dashboard card", () => {
  const show = async (results: Results) => {
    state.client = fakeSupabase(results);
    return html(
      await AllergenChangesWidget({
        workspace: { organisation: { id: "o1", slug: "test" } } as never,
      }),
    );
  };

  it("counts dishes, and says none are approved only when the read works", async () => {
    expect(await show({ allergen_recipes: { data: [recipe] } })).toContain(
      "1 dish approved for staff.",
    );
    expect(await show({})).toContain("No dishes approved yet.");
    const out = await show({ allergen_recipes: FAILED });
    expect(out).not.toContain("No dishes approved yet.");
    expect(out).toContain(m.allergens.loadFailed);
  });
});

describe("deliveries", () => {
  const d = m.foodSafety.deliveries;
  const delivery = {
    id: "d1",
    supplier_name: "Mill",
    outcome: "accepted",
    packaging_ok: true,
    dates_ok: true,
    chilled_temp_c: null,
    frozen_temp_c: null,
    recorded_by: "u2",
    recorded_at: "2026-12-22T08:00:00Z",
    photo_path: null,
  };
  const listed: Results = {
    fs_supplier_current: { data: [{ supplier_id: "s1", name: "Dairy", status: "approved" }] },
  };

  it("says there are none only when the read works", async () => {
    const none = await render(DeliveriesPage, listed);
    expect(none).toContain(d.none);
    expect(none).not.toContain(m.foodSafety.loadFailed);
    expect(none).not.toContain(d.suppliersLoadFailed);
    const out = await render(DeliveriesPage, { ...listed, fs_deliveries: FAILED });
    expect(out).not.toContain(d.none);
    expect(out).toContain(m.foodSafety.loadFailed);
    expect(out).toContain(d.addHeading);
  });

  it("does not leave a delivery without a name or its photo when those reads fail", async () => {
    const out = await render(DeliveriesPage, {
      ...listed,
      fs_deliveries: { data: [{ ...delivery, photo_path: "o1/p.jpg" }] },
      profiles: FAILED,
    });
    expect(out).toContain("Mill");
    expect(out).toContain(`Dates: OK · ${m.foodSafety.notLoaded}`);
    expect(out).toContain(m.foodSafety.photo.notLoaded);
  });

  it("can still record when the supplier list fails, without calling a supplier new", async () => {
    const out = await render(DeliveriesPage, { fs_supplier_current: FAILED }, { new: "1" });
    expect(out).toContain(d.suppliersLoadFailed);
    expect(out).toContain('name="supplierName"');
    expect(out).toContain('name="unapprovedReason"');
    expect(out).not.toContain(d.newWarning);
  });

  it("says document dates are missing when only the documents fail", async () => {
    const out = await render(
      DeliveriesPage,
      { ...listed, fs_supplier_documents: FAILED },
      { new: "1" },
    );
    expect(out).toContain("Dairy");
    expect(out).toContain(d.suppliersLoadFailed);
  });
});

describe("food safety equipment", () => {
  it("says there is none only when the read works", async () => {
    const e = m.foodSafety.equipment;
    expect(await render(EquipmentPage, { fs_equipment: { data: [fridge] } })).toContain("Fridge 1");
    const none = await render(EquipmentPage, {});
    expect(none).toContain(e.none);
    expect(none).not.toContain(m.foodSafety.loadFailed);
    const out = await render(EquipmentPage, { fs_equipment: FAILED });
    expect(out).not.toContain(e.none);
    expect(out).toContain(m.foodSafety.loadFailed);
  });

  const e = m.foodSafety.equipment;
  const at = { data: [{ ...fridge, department_id: "d1" }] };
  const rows = (over = {}) => ({
    data: [
      { id: "d1", name: "Bar", location_id: "l1", archived_at: null, ...over },
      { id: "d2", name: "Elsewhere kitchen", location_id: "l2", archived_at: null },
    ],
  });
  const home = {
    data: [{ equipment_id: fridge.id, department_id: "d1", department_kind: "bar", in_use: true }],
  };

  it("offers the property's departments and marks the one chosen", async () => {
    const out = await render(EquipmentPage, {
      fs_equipment: at,
      departments: rows(),
      fs_equipment_departments: home,
    });
    expect(out).toMatch(/<option value="d1" selected="">Bar</);
    expect(out).toContain(e.noDepartment);
    expect(out).not.toContain("Elsewhere kitchen");
    expect(out).not.toContain(e.departmentFallback);
    expect(out).not.toContain(e.departmentsLoadFailed);
  });

  it("keeps an archived department chosen and says everyone is told", async () => {
    const out = await render(EquipmentPage, {
      fs_equipment: at,
      departments: rows({ archived_at: "2026-12-01T00:00:00Z" }),
    });
    expect(out).toMatch(/<option value="d1" selected="">Bar \(archived\)</);
    expect(out).toContain(e.departmentFallback);
  });

  it("says departments did not load and leaves the field out, so saving cannot clear one", async () => {
    const out = await render(EquipmentPage, {
      fs_equipment: at,
      departments: FAILED,
      fs_equipment_departments: home,
    });
    expect(out).toContain(e.departmentsLoadFailed);
    expect(out).toContain("Fridge 1");
    expect(out).not.toContain('name="departmentId"');
    const half = await render(EquipmentPage, {
      fs_equipment: at,
      departments: rows(),
      fs_equipment_departments: FAILED,
    });
    expect(half).toContain(e.departmentsLoadFailed);
    expect(half).toContain('name="departmentId"');
    expect(half).not.toContain(e.departmentFallback);
  });
});

describe("HACCP plans", () => {
  it("does not say there is no plan, or offer to start one, when plans fail to load", async () => {
    const h = m.foodSafety.haccp;
    const none = await render(HaccpPage, {});
    expect(none).toContain(h.noPlan);
    expect(none).toContain(h.start);
    for (const table of ["fs_haccp_plans", "fs_haccp_versions"]) {
      const out = await render(HaccpPage, { [table]: FAILED });
      expect(out).toContain(h.loadError);
      expect(out).toContain(m.foodSafety.notLoaded);
      expect(out).not.toContain(h.noPlan);
      expect(out).not.toContain(h.start);
    }
  });
});

describe("temperatures", () => {
  it("shows the empty states only when the reads work", async () => {
    const results = { fs_equipment: { data: [fridge] } };
    const out = await render(TemperaturesPage, results);
    expect(out).toContain(m.foodSafety.temperatures.noneToday);
    expect(await render(TemperaturesPage, results, { tab: "recent" })).toContain(
      m.foodSafety.temperatures.noRecent,
    );
  });

  it("does not say nothing was logged when the readings fail to load", async () => {
    const results = { fs_equipment: { data: [fridge] }, fs_temperature_logs: FAILED };
    const out = await render(TemperaturesPage, results);
    expect(out).not.toContain(m.foodSafety.temperatures.noneToday);
    expect(out).not.toContain("not checked yet");
    expect(out).toContain(m.foodSafety.loadFailed);
    const recent = await render(TemperaturesPage, results, { tab: "recent" });
    expect(recent).not.toContain(m.foodSafety.temperatures.noRecent);
    expect(recent).toContain(m.foodSafety.loadFailed);
    expect(out).toContain("Fridge 1");
  });

  it("does not say there is no equipment, or that it was removed, when it fails to load", async () => {
    const out = await render(TemperaturesPage, {
      fs_equipment: FAILED,
      fs_temperature_logs: { data: [log] },
    });
    expect(out).not.toContain(m.foodSafety.temperatures.noEquipment);
    expect(out).not.toContain(m.foodSafety.archivedEquipment);
    expect(out).toContain(m.foodSafety.loadFailed);
  });
});

describe("cleaning", () => {
  it("does not say nothing is left to sign off when the schedule fails to load", async () => {
    const ok = await render(CleaningPage, {});
    expect(ok).toContain(m.foodSafety.cleaning.noneDue);
    for (const sp of [{}, { tab: "done" }]) {
      const out = await render(CleaningPage, { fs_cleaning_schedule: FAILED }, sp);
      expect(out).not.toContain(m.foodSafety.cleaning.noneDue);
      expect(out).not.toContain(m.foodSafety.cleaning.noneDone);
      expect(out).toContain(m.foodSafety.loadFailed);
    }
    const tasks = await render(CleaningPage, { fs_cleaning_schedule: FAILED }, { tab: "schedule" });
    expect(tasks).toContain(m.foodSafety.cleaning.noTasks);
  });

  it("says so when the sign-off photos fail to load, or a photo has no link", async () => {
    const done = {
      fs_cleaning_schedule: {
        data: [
          {
            task_id: "k1",
            location_id: "l1",
            title: "Clean the fryer",
            status: "done",
            frequency: "daily",
            period_start: "2026-12-22",
            period_end: "2026-12-22",
            signoff_id: "g1",
            signed_by: null,
            signed_at: "2026-12-22T08:00:00Z",
          },
        ],
      },
    };
    const clean = m.foodSafety.cleaning;
    const none = await render(CleaningPage, done, { tab: "done" });
    expect(none).not.toContain(clean.photosLoadFailed);
    expect(none).not.toContain(m.foodSafety.photo.notLoaded);
    const out = await render(
      CleaningPage,
      { ...done, fs_cleaning_signoffs: FAILED },
      { tab: "done" },
    );
    expect(out).toContain(clean.photosLoadFailed);
    const noLink = await render(
      CleaningPage,
      { ...done, fs_cleaning_signoffs: { data: [{ id: "g1", photo_path: "o1/p.jpg" }] } },
      { tab: "done" },
    );
    expect(noLink).toContain(m.foodSafety.photo.notLoaded);
  });

  it("does not say there are no tasks when they fail to load", async () => {
    const out = await render(CleaningPage, { fs_cleaning_tasks: FAILED }, { tab: "schedule" });
    expect(out).not.toContain(m.foodSafety.cleaning.noTasks);
    expect(out).toContain(m.foodSafety.loadFailed);
  });
});

describe("records for an inspection", () => {
  const none = (out: string) => out.split(m.foodSafety.records.none).length - 1;

  it("says nothing was recorded only when every read works", async () => {
    const out = await render(RecordsPage, {});
    expect(none(out)).toBe(5);
    expect(out).toContain(m.foodSafety.records.haccpNone);
    expect(out).not.toContain(m.foodSafety.records.loadFailed);
  });

  it.each([
    "fs_temperature_logs",
    "fs_cleaning_schedule",
    "fs_deliveries",
    "incident_reports",
    "corrective_actions",
  ])("does not say nothing was recorded when %s fails, and keeps the rest", async (table) => {
    const out = await render(RecordsPage, { [table]: FAILED });
    expect(none(out)).toBe(4);
    expect(out).toContain(m.foodSafety.records.loadFailed);
    expect(out).toContain(m.foodSafety.loadFailed);
  });

  it("does not say there is no HACCP plan when it fails to load", async () => {
    const out = await render(RecordsPage, { fs_haccp_versions: FAILED });
    expect(out).not.toContain(m.foodSafety.records.haccpNone);
    expect(out).toContain(m.foodSafety.records.loadFailed);
  });

  it("does not leave a reading without a name when the names fail to load", async () => {
    const out = await render(RecordsPage, {
      fs_temperature_logs: { data: [log] },
      profiles: FAILED,
    });
    expect(out).toContain(m.foodSafety.notLoaded);
    expect(out).toContain(m.foodSafety.records.loadFailed);
  });
});

describe("timesheets", () => {
  const shift = {
    id: "s1",
    membership_id: "m1",
    starts_at: "2026-12-21T09:00:00Z",
    ends_at: "2026-12-21T17:00:00Z",
    break_minutes: 30,
  };
  const entry = {
    id: "n1",
    membership_id: "m1",
    shift_id: "s1",
    clock_in_at: "2026-12-21T09:00:00Z",
    clock_out_at: "2026-12-21T17:00:00Z",
    break_minutes_override: null,
    status: "completed",
    method: "qr",
  };
  const week: Results = { shifts: { data: [shift] }, time_entries: { data: [entry] } };
  const NO_SHOW = "shift with nobody clocked in";
  const sheets = m.time.sheets;
  beforeEach(() => {
    state.team = [{ membershipId: "m1", name: "Ana", locationIds: ["l1"] }];
  });

  it("shows a missed shift when the reads work", async () => {
    expect(await render(TimesheetsPage, { shifts: { data: [shift] } })).toContain(NO_SHOW);
    expect(await render(TimesheetsPage, {})).toContain(sheets.empty);
  });

  it("does not call anyone a no-show when clocked time or leave fails to load", async () => {
    for (const table of ["time_entries", "leave_requests"]) {
      const out = await render(TimesheetsPage, { shifts: { data: [shift] }, [table]: FAILED });
      expect(out).not.toContain(NO_SHOW);
      expect(out).toContain(sheets.loadFailed);
    }
  });

  it("does not say there is nothing to approve when clocked time fails to load", async () => {
    const out = await render(TimesheetsPage, { time_entries: FAILED });
    expect(out).not.toContain(sheets.allApproved);
    expect(out).not.toContain(sheets.empty);
    expect(out).toContain(sheets.loadFailed);
  });

  it("does not show hours without their breaks when the breaks fail to load", async () => {
    expect(await render(TimesheetsPage, week)).toContain("8 h 0 min paid");
    const out = await render(TimesheetsPage, { ...week, time_breaks: FAILED });
    expect(out).not.toContain("8 h 0 min paid");
    expect(out).toContain(sheets.loadFailed);
  });

  it("says so when shifts without a timesheet fail to load", async () => {
    const candidate = {
      shift_id: "s1",
      membership_id: "m1",
      starts_at: shift.starts_at,
      ends_at: shift.ends_at,
      break_minutes: 0,
      state: "create",
    };
    const ok = await render(TimesheetsPage, { rota_timesheet_candidates: { data: [candidate] } });
    expect(ok).toContain(sheets.fromRota.create);
    // None, or not theirs to create (the function refuses): no card, as before.
    const refused = { data: null, error: { code: "42501" } };
    for (const result of [{ data: [] }, refused]) {
      const none = await render(TimesheetsPage, { rota_timesheet_candidates: result });
      expect(none).not.toContain(sheets.fromRota.title);
    }
    const out = await render(TimesheetsPage, { rota_timesheet_candidates: FAILED });
    expect(out).toContain(sheets.fromRota.title);
    expect(out).toContain(sheets.fromRota.loadFailed);
    expect(out).not.toContain(sheets.fromRota.none);
  });

  it("says so when the under-18 break check fails to load", async () => {
    expect(await render(TimesheetsPage, week)).not.toContain(sheets.youngLoadFailed);
    const out = await render(TimesheetsPage, { ...week, rota_young_workers: FAILED });
    expect(out).toContain(sheets.youngLoadFailed);
  });

  it("says so when the cost comparison fails to load, and nothing when it is refused", async () => {
    state.seesPay = true;
    try {
      expect(await render(TimesheetsPage, {})).not.toContain(sheets.cost.loadFailed);
      for (const read of ["labour_cost", "labour_cost_actual"]) {
        const out = await render(TimesheetsPage, { [read]: FAILED });
        expect(out).toContain(sheets.cost.loadFailed);
        expect(out).not.toContain("£0.00");
        const refused = { data: null, error: { code: "42501" } };
        expect(await render(TimesheetsPage, { [read]: refused })).not.toContain(
          sheets.cost.loadFailed,
        );
      }
    } finally {
      state.seesPay = false;
    }
  });

  it("says so when the clock photos fail to load", async () => {
    expect(await render(TimesheetsPage, {})).not.toContain(sheets.photosLoadFailed);
    expect(await render(TimesheetsPage, { clock_photos: FAILED })).toContain(
      sheets.photosLoadFailed,
    );
  });

  it("does not say nobody has clocked in when today's clock-ins fail to load", async () => {
    const feed = messages.app.dashboard.clockFeed;
    const ws = await getWorkspace("test");
    const show = async (results: Results) => {
      state.client = fakeSupabase(results);
      return html(await ClockFeed({ ws }));
    };
    expect(await show({})).toContain(feed.empty);
    const out = await show({ time_entries: FAILED });
    expect(out).toContain(feed.loadFailed);
    expect(out).not.toContain(feed.empty);
  });

  it("does not say clocking is not set up when the clock's status fails to load", async () => {
    const clock = m.time.clock;
    expect(await render(ClockPage, {})).toContain("Clocking hasn");
    const out = await render(ClockPage, { clock_status: FAILED });
    expect(out).not.toContain("Clocking hasn");
    expect(out).toContain(clock.loadFailed);
  });

  it("keeps the hours but not a zero rota when the rota fails to load", async () => {
    const out = await render(TimesheetsPage, { ...week, shifts: FAILED });
    expect(out).toContain("8 h 0 min paid");
    expect(out).not.toContain("0 h 0 min on the rota");
    expect(out).not.toContain(m.time.flags.unplanned);
    expect(out).toContain(sheets.loadFailed);
  });
});

describe("holiday requests to decide", () => {
  const review = m.requests.review;
  const leave = {
    id: "r1",
    membership_id: "m1",
    leave_type_id: "k1",
    kind: "holiday",
    starts_on: "2027-01-04",
    ends_on: "2027-01-05",
    status: "pending",
    hours_per_day: null,
    created_at: "2026-12-20T10:00:00Z",
  };
  const waiting: Results = { leave_requests: { data: [leave] } };
  beforeEach(() => {
    state.team = [{ membershipId: "m1", name: "Ana", locationIds: ["l1"] }];
  });

  it("does not say there is nothing to decide when the requests fail to load", async () => {
    expect(await render(RequestsPage, {})).toContain(review.empty);
    const out = await render(RequestsPage, { leave_requests: FAILED });
    expect(out).not.toContain(review.empty);
    expect(out).toContain(review.loadFailed);
  });

  it("does not say there are no shifts or busy days when those reads fail", async () => {
    const ok = await render(RequestsPage, waiting);
    expect(ok).toContain(review.noShifts);
    expect(ok).toContain(review.notBusy);
    const out = await render(RequestsPage, { ...waiting, shifts: FAILED, rota_events: FAILED });
    expect(out).not.toContain(review.noShifts);
    expect(out).not.toContain(review.notBusy);
    expect(out).toContain(review.noOverlaps);
    expect(out).toContain(review.detailsFailed);
  });

  it("does not say nobody else is off when the departments fail to load", async () => {
    const out = await render(RequestsPage, { ...waiting, employee_assignments: FAILED });
    expect(out).toContain("Ana");
    expect(out).not.toContain(review.noOverlaps);
    expect(out).toContain(review.detailsFailed);
  });
});

describe("spa appointment", () => {
  const spa = m.spa.appointment;
  const results: Results = {
    spa_appointments: {
      data: {
        id: RECIPE_ID,
        location_id: "l1",
        guest_name: "Guest A",
        starts_at: "2026-12-22T10:00:00Z",
        ends_at: "2026-12-22T11:00:00Z",
        status: "booked",
        source: "manual",
        treatment_id: null,
        room_id: "r1",
        therapist_id: "m1",
        booking_id: "b1",
      },
    },
    spa_consult_status: { data: "not_needed" },
    spa_rooms: { data: { id: "r1", name: "Room 1" } },
    spa_bookings: { data: { ref: "SPA-1" } },
    memberships: { data: { id: "m1", user_id: "u1" } },
    profiles: { data: [{ id: "u1", full_name: "Ana" }] },
  };
  const show = (over: Results) =>
    render(
      SpaAppointmentPage,
      // The lists behind the move form are not under test here.
      { ...results, spa_therapist_treatments: { data: [] }, ...over },
      {},
      { id: RECIPE_ID },
    );
  const detail = (out: string, label: string) =>
    new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>(.*?)</dd>`).exec(out)?.[1];

  it("says Not set only when nothing is set", async () => {
    const unset = { ...(results.spa_appointments.data as object), room_id: null, booking_id: null };
    const out = await show({ spa_appointments: { data: unset }, spa_rooms: { data: [] } });
    expect(detail(out, spa.room)).toBe(spa.none);
    expect(detail(out, spa.therapist)).toBe("Ana");
    expect(detail(out, spa.booking)).toBeUndefined();
  });

  it.each([
    ["spa_rooms", spa.room],
    ["memberships", spa.therapist],
    ["profiles", spa.therapist],
    ["spa_bookings", spa.booking],
  ])("says so when %s fails to load", async (table, label) => {
    const out = await show({
      spa_rooms: { data: [{ id: "r1", name: "Room 1" }] },
      [table]: FAILED,
    });
    expect(detail(out, label)).toBe(spa.notLoaded);
  });

  it("says so where the move form would be when the rooms fail to load", async () => {
    expect(await show({ spa_rooms: FAILED })).toContain(m.spa.loadFailed);
  });
});

describe("spa treatments", () => {
  const lists: Results = {
    spa_treatments: {
      data: [{ id: "t1", name: "Massage", minutes: 60, archived_at: null, room_kinds: [] }],
    },
    memberships: { data: [{ id: "m1", user_id: "u1" }] },
    profiles: { data: [{ id: "u1", full_name: "Alex Therapist" }] },
  };

  it("offers the links and extras when everything loads", async () => {
    expect(await render(TreatmentsPage, lists, { tab: "who" })).toContain("LINKS_FORM");
    expect(await render(TreatmentsPage, lists)).toContain("EXTRAS_FORM");
  });

  it("offers no form that would unlink a therapist when the links fail to load", async () => {
    const out = await render(
      TreatmentsPage,
      { ...lists, spa_therapist_treatments: FAILED },
      { tab: "who" },
    );
    expect(out).toContain(m.spa.loadFailed);
    expect(out).not.toContain("LINKS_FORM");
  });

  it("offers no form that would remove equipment when it fails to load", async () => {
    const out = await render(TreatmentsPage, { ...lists, spa_treatment_equipment: FAILED });
    expect(out).toContain(m.spa.loadFailed);
    expect(out).not.toContain("EXTRAS_FORM");
  });
});

describe("downloads", () => {
  it.each([
    ["the allergen chart", chartExport, dishes, "allergen_dish_versions"],
    ["the timesheets", timesheetExport, {} as Results, "time_entries"],
  ])("refuses %s rather than leave rows out", async (_name, get, ok, table) => {
    const status = async (results: Results) => {
      state.client = fakeSupabase(results);
      const req = new NextRequest("http://localhost/export?format=csv");
      return (await get(req, { params: Promise.resolve({ orgSlug: "test" }) })).status;
    };
    expect(await status(ok)).toBe(200);
    expect(await status({ ...ok, [table]: FAILED })).toBe(503);
  });
});
