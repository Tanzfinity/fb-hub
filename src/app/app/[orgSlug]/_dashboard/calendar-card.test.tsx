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
vi.mock("./data", () => ({
  loadCalendar: vi.fn(async () => ({
    events: { data: [], error: null },
    leave: { data: null, error: "hidden" },
  })),
}));

const { CalendarCard } = await import("./calendar-card");
const { CalendarMonth } = await import("./calendar-view");

type El = { type: unknown; key: string | null; props: { children?: unknown } };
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

const ws = {
  user: { aal: "aal1" },
  organisation: { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: [] },
  permissions: new Set(["events.manage"]),
  enabledModules: new Set(["events"]),
} as unknown as Workspace;
const house = { id: "loc", name: "Oakmere House" };
const brasserie = { id: "loc2", name: "Brasserie" };
const one = (p: typeof house): PropertyScope => ({
  mode: "one",
  current: p,
  properties: [house, brasserie],
  locationIds: [p.id],
});
const all: PropertyScope = { ...one(house), mode: "all", locationIds: ["loc", "loc2"] };

const keyFor = async (scope: PropertyScope) =>
  find(
    await CalendarCard({ ctx: { ws, scope, today: "2026-12-07", month: "2026-12", query: {} } }),
    CalendarMonth,
  )?.key;

describe("CalendarCard", () => {
  it("starts the month switcher again when the property scope changes", async () => {
    // A new instance drops any month request still on its way for the old property.
    const keys = [await keyFor(one(house)), await keyFor(one(brasserie)), await keyFor(all)];
    expect(keys.every(Boolean)).toBe(true);
    expect(new Set(keys).size).toBe(3);
    expect(await keyFor(one({ ...house }))).toBe(keys[0]);
  });
});
