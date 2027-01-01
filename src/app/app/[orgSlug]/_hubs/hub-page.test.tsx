import type { ReactNode } from "react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";
import { FAILED, fakeSupabase, type FakeResult } from "@/test/fake-supabase";

// The hubs follow the approved Kitchen picture: three boxes, the prep list, then the day's
// figures. Every fact, link and warning the old cards held is still on the page.
const state = vi.hoisted(() => ({
  client: {} as unknown,
  may: true,
  prep: true,
  not: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/test/kitchen" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/help/page-help", () => ({ PageHelp: () => null }));
vi.mock("@/components/app-shell/workspace-menus", () => ({
  loadMenus: async () => ({
    base: "/app/test",
    menus: [
      {
        key: "fnb",
        columns: [
          {
            key: "service",
            pages: [
              { href: "/app/test/restaurant", label: "Restaurant" },
              { href: "/app/test/kitchen", label: "Kitchen" },
              { href: "/app/test/kitchen/prep", label: "Prep list" },
            ],
          },
        ],
      },
    ],
  }),
}));
vi.mock("@/modules/fnb/actions", () => ({ setPrepTaskStatus: async () => ({}) }));
vi.mock("@/core/tenancy", () => ({
  can: (_: unknown, p: string) => state.may && !state.not.includes(p),
  getWorkspace: async () => ({
    organisation: { id: "o1", slug: "test", name: "Test" },
    user: { id: "u1" },
    membershipId: "m1",
    departmentIds: new Set(),
    wholePropertyLocationIds: new Set(["l1"]),
    enabledModules: new Set([
      ...["daily_operations", "food_safety", "incidents", "handovers", "rota", "events"],
      ...["stock", "allergens"],
    ]),
  }),
}));
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: { id: "l1", name: "Hotel" } }),
}));
vi.mock("@/core/property-limits", () => ({
  worksAt: async () => ({ covered: true, failed: false }),
}));
vi.mock("@/core/kitchen-boards", () => ({
  kitchenBoards: async () => ({ failed: false, prep: state.prep, eightySix: true }),
}));
vi.mock("@/core/people", () => ({
  listTeam: async () => [{ membershipId: "m2", userId: "u2", name: "Rhys Lewis" }],
  listFormerPeople: async () => [],
}));
vi.mock("@/modules/rota/scope", () => ({ coversWholeProperty: () => true }));
vi.mock("@/modules/rota/calendar", () => ({
  loadDailyCovers: async () => ({ data: [{ covers: 81 }], error: null }),
}));
vi.mock("@/components/overview/todays-checklists", () => ({
  getTodaysChecklists: async () => ({
    data: [
      {
        template_id: "t1",
        template_name: "Opening checks",
        location_id: "l1",
        run_status: null,
        is_overdue: true,
      },
    ],
    error: null,
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => state.client }));

import { HubPage } from "./hub-page";
import type { HubKind } from "./plan";

const log = (id: string, reading_c: number, in_range: boolean, time: string) => ({
  equipment_id: id,
  reading_c,
  in_range,
  recorded_at: `2026-12-23T${time}:00Z`,
});
const day: Record<string, FakeResult> = {
  fs_equipment: {
    data: [
      { id: "e1", name: "Dessert fridge", kind: "display", min_c: null, max_c: 8 },
      { id: "e2", name: "Chest freezer", kind: "freezer", min_c: null, max_c: -18 },
      { id: "e3", name: "Bar fridge", kind: "fridge", min_c: null, max_c: 5 },
    ],
  },
  fs_temperature_logs: {
    data: [
      log("e1", 9.1, false, "15:00"),
      log("e1", 8.6, false, "14:10"),
      log("e1", 4, true, "09:00"),
      log("e2", -19, true, "09:00"),
    ],
  },
  fs_cleaning_schedule: {
    data: [
      {
        task_id: "c1",
        title: "Sanitise surfaces",
        area: "Larder",
        location_id: "l1",
        period_end: "2026-12-23",
        status: "missed",
      },
    ],
  },
  fs_deliveries: {
    data: [
      {
        id: "d1",
        supplier_name: "Harbour Fish",
        outcome: "rejected",
        recorded_at: "2026-12-23T08:00:00Z",
      },
    ],
  },
  incident_reports: {
    data: [
      { id: "i1", title: "Broken tile", severity: "high", reported_at: "2026-12-23T10:00:00Z" },
    ],
  },
  st_items: {
    data: [{ id: "s1", name: "Brioche buns", on_hand: 3, reorder_level: 5 }],
  },
  allergen_recipes: { count: 4 },
  fnb_prep_lists: { data: [{ id: "p1", period: "all_day", closed_at: null }] },
  fnb_prep_tasks: {
    data: [
      {
        id: "k1",
        name: "Chicken stock",
        quantity: 10,
        unit: "litre",
        status: "done",
        assigned_to: "m2",
        list_id: "p1",
      },
      {
        id: "k2",
        name: "Salad garnish",
        quantity: 1,
        unit: "box",
        status: "to_do",
        assigned_to: null,
        list_id: "p1",
      },
    ],
  },
  fnb_eighty_six: {
    data: [{ id: "x1", name: "Sea bass", area: "kitchen", marked_at: "2026-12-23T13:20:00Z" }],
  },
};

async function page(kind: HubKind, results = day) {
  state.client = fakeSupabase(results);
  const node: ReactNode = await HubPage({ orgSlug: "test", kind });
  return (
    await drawn(
      <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
        {node}
      </NextIntlClientProvider>,
    )
  ).replaceAll("&#x27;", "'");
}
const h2s = (html: string) =>
  [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((x) => x[1].replaceAll("&amp;", "&"));
const m = messages.app.hubs;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-23T16:00:00Z"), toFake: ["Date"] });
  state.may = true;
  state.prep = true;
});

describe("the Kitchen", () => {
  it("has the boxes of the approved picture, then the day's figures", async () => {
    const html = await page("kitchen");
    expect(h2s(html)).toEqual([
      "Needs you here",
      "Fridges and freezers",
      "Off the menu (86)",
      "Prep list",
      "Today's figures",
    ]);
    expect(html).toContain("Food &amp; Beverage, Wednesday 23 December");
    expect(html).toContain("Dessert fridge: 9.1°C");
    expect(html).toContain("Limit is 8°C or below");
    // Since the first of the readings outside the limits, not the last.
    expect(html).toContain("Since 14:10");
    expect(html).toContain("−19°C");
    expect(html).toContain("Not checked yet");
    expect(html).toContain("2 of 3 done");
    expect(html).toContain("Sanitise surfaces");
    expect(html).toContain("Harbour Fish");
    expect(html).toContain("Since 13:20");
  });

  it("ticks a prep task with the fields the prep list sends", async () => {
    const html = await page("kitchen");
    const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? [];
    expect(forms).toHaveLength(2);
    expect(forms[0]).toContain('name="orgSlug" value="test"');
    expect(forms[0]).toContain('name="taskId" value="k1"');
    expect(forms[0]).toContain('name="status" value="to_do"');
    expect(forms[1]).toContain('name="taskId" value="k2"');
    expect(forms[1]).toContain('name="status" value="done"');
    expect(html).toContain("Rhys Lewis");
    expect(html).toContain("Nobody yet");
  });

  it("offers no tick box to someone whose department does not do the prep", async () => {
    state.prep = false;
    const html = await page("kitchen");
    expect(html).not.toContain("<form");
    expect(html).toContain("Salad garnish");
    expect(html).not.toContain(m.actions.addPrep);
  });

  it("keeps the HACCP and approval wording and every link of the old cards", async () => {
    const html = await page("kitchen");
    expect(html).toContain(m.cards.haccp.note);
    expect(html).toContain(m.cards.recipes.note);
    for (const path of [
      ...["/food-safety", "/food-safety/deliveries", "/food-safety/cleaning", "/allergens/dishes"],
      ...["/rota", "/stock", "/food-safety/haccp", "/food-safety/records", "/eighty-six"],
    ])
      expect(html).toContain(`href="/app/test${path}"`);
  });

  it("never says nothing needs you when a read failed", async () => {
    const failed = Object.fromEntries(Object.keys(day).map((k) => [k, FAILED]));
    const html = await page("kitchen", failed);
    expect(html).toContain(m.loadFailed);
    expect(html).not.toContain(m.needs.empty);
    expect(html).not.toContain(m.cards.eightySix.empty);
    expect(html).not.toContain(m.cards.prep.empty);
  });
});

describe("the dish list in the Kitchen", () => {
  it("opens the allergen pages people may read when they may not edit dishes", async () => {
    state.not = ["allergens.manage", "allergens.approve"];
    try {
      const html = await page("kitchen");
      expect(html).toContain('href="/app/test/allergens"');
      expect(html).not.toContain('href="/app/test/allergens/dishes"');
    } finally {
      state.not = [];
    }
  });
});

describe("the inspection pack in the Kitchen", () => {
  it("is not offered to staff who may record but not manage food safety", async () => {
    state.not = ["food_safety.manage"];
    try {
      const html = await page("kitchen");
      expect(html).toContain('href="/app/test/food-safety/haccp"');
      expect(html).not.toContain('href="/app/test/food-safety/records"');
    } finally {
      state.not = [];
    }
  });
});

describe("the Restaurant and the Bar", () => {
  it("keep the allergen warning beside the allergen chart", async () => {
    for (const kind of ["restaurant", "bar"] as const) {
      const html = await page(kind);
      expect(html).toContain(m.allergenDisclaimer);
      expect(html).toContain('href="/app/test/allergens/chart"');
      expect(html).toContain(m.cards.refusals.note);
      expect(html).toContain('href="/app/test/bar/refusals"');
      expect(h2s(html)).toHaveLength(4);
      expect(html).toContain("Opening checks");
    }
  });

  it("show covers, bookings and issues in the Restaurant, stock and the till in the Bar", async () => {
    const restaurant = await page("restaurant");
    for (const word of ["81", "Bookings", "Not connected", "Broken tile"])
      expect(restaurant).toContain(word);
    const bar = await page("bar");
    for (const word of ["Stock to watch", "3 left", "Till sales"]) expect(bar).toContain(word);
  });
});
