import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
const data = vi.hoisted(() => ({
  loadChecksToday: vi.fn(),
  loadChecksWeek: vi.fn(),
  loadFoodSafetyWeek: vi.fn(),
  loadAllergenCounts: vi.fn(),
  loadCalendar: vi.fn(),
}));
vi.mock("./data", () => data);

const { FoodSafetyCard } = await import("./food-safety-card");
const { FoodSafetyFigures } = await import("./food-safety-figures");

type El = { type: unknown; key: string | null; props: { children?: unknown } };
/** The first element of `type` in a rendered tree (server components already resolved). */
function find(node: unknown, type: unknown): El | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = find(n, type);
      if (hit) return hit;
    }
    return null;
  }
  if (!node || typeof node !== "object" || !("props" in node)) return null;
  const el = node as El;
  return el.type === type ? el : find(el.props.children, type);
}

const ws = (permissions: string[]) =>
  ({
    user: { aal: "aal1" },
    organisation: { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: [] },
    permissions: new Set(permissions),
    enabledModules: new Set(["food_safety", "reporting", "daily_operations"]),
  }) as unknown as Workspace;
const scope: PropertyScope = {
  mode: "one",
  current: { id: "loc", name: "Oakmere House" },
  properties: [{ id: "loc", name: "Oakmere House" }],
  locationIds: ["loc"],
};
const ctx = (w: Workspace, s: PropertyScope = scope) => ({
  ws: w,
  scope: s,
  today: "2026-12-07",
  month: "2026-12",
  query: {},
});
const brasserie: PropertyScope = {
  mode: "one",
  current: { id: "loc2", name: "Brasserie" },
  properties: [scope.current!, { id: "loc2", name: "Brasserie" }],
  locationIds: ["loc2"],
};
const all: PropertyScope = { ...brasserie, mode: "all", locationIds: ["loc", "loc2"] };

describe("FoodSafetyCard", () => {
  it("renders without the 7-day food safety report: that loads after the first paint", async () => {
    data.loadChecksToday.mockResolvedValue({ data: [], error: null });
    data.loadChecksWeek.mockResolvedValue({
      data: {
        daily: [],
        onTime: true,
        categories: { opening: { due: 4, onTime: 3 }, closing: { due: 2, onTime: 2 } },
        total: { due: 6, onTime: 5 },
      },
      error: null,
    });
    const html = renderToStaticMarkup(await FoodSafetyCard({ ctx: ctx(ws(["reports.view"])) }));
    expect(data.loadFoodSafetyWeek).not.toHaveBeenCalled();
    expect(data.loadAllergenCounts).not.toHaveBeenCalled();
    expect(html).toContain("Food safety");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Loading food safety figures…");
  });

  it("warns when the checks over the week could not be read", async () => {
    data.loadChecksToday.mockResolvedValue({ data: [], error: null });
    data.loadChecksWeek.mockResolvedValue({ data: null, error: "failed" });
    const html = renderToStaticMarkup(await FoodSafetyCard({ ctx: ctx(ws(["reports.view"])) }));
    expect(html).toContain("Food safety figures couldn&#x27;t be loaded");
  });

  it("is not shown without reports.view", async () => {
    expect(await FoodSafetyCard({ ctx: ctx(ws([])) })).toBeNull();
  });

  it("starts the figures again (a new load) when the property scope changes", async () => {
    data.loadChecksToday.mockResolvedValue({ data: [], error: null });
    data.loadChecksWeek.mockResolvedValue({ data: null, error: "hidden" });
    const keyFor = async (s: PropertyScope) =>
      find(await FoodSafetyCard({ ctx: ctx(ws(["reports.view"]), s) }), FoodSafetyFigures)?.key;
    const keys = [await keyFor(scope), await keyFor(brasserie), await keyFor(all)];
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(3);
    expect(await keyFor({ ...scope })).toBe(keys[0]);
  });
});
