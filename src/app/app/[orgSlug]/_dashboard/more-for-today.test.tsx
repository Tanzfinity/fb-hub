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
// The cards inside read the database; only the section around them is tested here.
vi.mock("@/components/overview/departments-today", () => ({ DepartmentsToday: () => null }));
vi.mock("@/components/overview/birthdays", () => ({ BirthdaysCard: () => null }));
vi.mock("@/modules/rota/components/working-today", () => ({ WorkingToday: () => null }));
vi.mock("@/modules/hr/components/weekly-cost", () => ({ WeeklyCost: () => null }));
vi.mock("@/modules/time/components/clock-feed", () => ({ ClockFeed: () => null }));
vi.mock("@/modules/allergens/components/allergen-widget", () => ({
  AllergenChangesWidget: () => null,
}));

const { MoreForToday } = await import("./more-for-today");

const ws = {
  organisation: { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: [] },
  permissions: new Set(),
  enabledModules: new Set(),
} as unknown as Workspace;
const house = { id: "11111111-1111-4111-8111-111111111111", name: "Oakmere House" };
const brasserie = { id: "22222222-2222-4222-8222-222222222222", name: "Brasserie" };
const scope = (mode: "one" | "all"): PropertyScope => ({
  mode,
  current: house,
  properties: [house, brasserie],
  locationIds: mode === "one" ? [house.id] : [house.id, brasserie.id],
});
const render = async (mode: "one" | "all") =>
  renderToStaticMarkup(
    await MoreForToday({
      ctx: { ws, scope: scope(mode), today: "2026-12-07", month: "2026-12", query: {} },
    }),
  );

describe("MoreForToday", () => {
  it("names the property its cards show when the overview covers all properties", async () => {
    expect(await render("all")).toContain("At Oakmere House");
  });

  it("needs no property line when the overview shows one property", async () => {
    expect(await render("one")).not.toContain("At Oakmere House");
  });
});
