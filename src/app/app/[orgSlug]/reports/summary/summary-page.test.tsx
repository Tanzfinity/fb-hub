import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";

/** The Operations summary: every figure once, in four parts (design 2026-12-23, section 7). */
const h = vi.hoisted(() => ({
  perms: null as string[] | null,
  modules: null as string[] | null,
  aal: "aal2",
  data: {} as Record<string, unknown>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (n: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: n as "app" }),
}));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {} }),
  usePathname: () => "/app/x/reports/summary",
}));
vi.mock("@/lib/supabase/server", async () => {
  const { fakeSupabase } = await import("@/test/fake-supabase");
  return { createClient: async () => fakeSupabase(h.data as never) };
});
const property = { id: "p1", name: "Oakmere House" };
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: property, properties: [property] }),
  getPropertyScope: async () => ({
    mode: "one",
    current: property,
    properties: [property],
    locationIds: ["p1"],
  }),
}));
vi.mock("@/core/property-limits", async (orig) => ({
  ...(await orig<object>()),
  propertyLimits: async () => ({
    failed: false,
    limited: new Map(),
    locations: [],
    covers: () => true,
  }),
}));
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal: h.aal },
      organisation: { id: "org", slug: "x", name: "Oakmere", created_at: "2026-01-01T00:00:00Z" },
      membershipId: "m",
      permissions: new Set(h.perms ?? PERMISSIONS),
      enabledModules: new Set(h.modules ?? MODULE_KEYS),
      departmentIds: new Set(),
      assignedLocationIds: new Set(["p1"]),
      unreadCount: 0,
    }),
  };
});

const report = {
  from: "2026-12-01",
  to: "2026-12-07",
  today: "2026-12-24",
  since: "2026-01-01",
  checklists: {
    due: 40,
    completed: 30,
    on_time: 20,
    daily: [{ date: "2026-12-01", due: 40, completed: 30 }],
    most_missed: [{ name: "Closing checks", missed: 7, due: 9 }],
  },
  temperatures: { readings: 81, out_of_range: 3 },
  corrective_actions: { opened: 12, resolved: 5, open_now: 6, median_hours_to_resolve: 13 },
  tasks: {
    created: 52,
    completed: 41,
    completed_on_time: 30,
    completed_with_due: 40,
    overdue_now: 8,
  },
  issues: {
    reported: 17,
    resolved: 11,
    open_now: 9,
    median_hours_to_resolve: 26,
    by_kind: { maintenance: 14 },
    by_severity: {},
  },
  handovers: { submitted: 20, acknowledged: 19, median_minutes_to_acknowledge: 33 },
  briefings: { published: 22, acknowledgements: 99 },
};
const DATA = {
  report_operations: { data: report },
  report_labour: {
    data: [
      {
        location_id: "p1",
        name: "Oakmere House",
        planned_minutes: 6000,
        training_minutes: 120,
        open_shifts: 4,
        worked_minutes: 5400,
        budget_hours: 110,
        budget_cost_pence: 200000,
        forecast_covers: 500,
        forecast_sales_pence: 900000,
        forecast_days: 7,
      },
    ],
  },
  labour_cost_breakdown: { data: [{ location_id: "p1", cost_pence: 150000 }] },
  report_food_safety: {
    data: [
      {
        location_id: "p1",
        name: "Oakmere House",
        readings: 70,
        out_of_range: 5,
        equipment_days: 50,
        equipment_days_logged: 48,
        cleaning_due: 30,
        cleaning_done: 21,
        cleaning_late: 3,
        cleaning_missed: 6,
        deliveries: 16,
        deliveries_rejected: 1,
        deliveries_with_issue: 2,
        incidents: 10,
        incidents_open: 7,
        actions_opened: 18,
        actions_resolved: 15,
        actions_median_hours: 29,
      },
    ],
  },
  report_audits: { data: { properties: [], trend: [] } },
  report_stock: { data: { properties: [], reasons: [], top_waste: [] } },
  report_events: { data: { properties: [], types: [] } },
  report_event_enquiries: { data: { months: [], types: [] } },
};

const page = async (search: Record<string, string> = {}) => {
  const { default: Page } = await import("./page");
  return drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x" }),
      searchParams: Promise.resolve({
        period: "custom",
        from: "2026-12-01",
        to: "2026-12-07",
        ...search,
      }),
    } as never),
  );
};
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const r = messages.reports;

describe("Operations summary", () => {
  beforeEach(() => {
    h.perms = h.modules = null;
    h.aal = "aal2";
    h.data = DATA;
  });

  it("Operations has every figure of the old boxes", async () => {
    const text = words(await page());
    for (const x of [
      "75%",
      "30 of 40 due",
      "50%",
      "of 81 readings",
      "13 h",
      "12 raised · 6 open now",
      "41",
      "52 created",
      "Overdue now 8",
      "17",
      "11 resolved",
      "26 h",
      "9 open now",
      "95%",
      "19 of 20",
      "33 min",
      "22",
      "99",
      "Closing checks 7 missed of 9",
      r.issues.byKind,
      r.checklists.hint,
      r.disclaimer,
    ])
      expect(text).toContain(x);
    expect(text).toContain("Figures include only the properties and departments you can see.");
    expect(text).toContain("Your reports go back to 01/01/2026");
  });

  it("Food safety has its figures, the not-a-rating line and the audits", async () => {
    const text = words(await page({ tab: "food" }));
    for (const x of [
      "96%",
      "48 of 50",
      "of 70 equipment readings (7%)",
      "80%",
      "21 on time · 3 late · 6 missed",
      "1 rejected · 2 accepted with an issue",
      "7 open now",
      "15 resolved · typical time to fix 29 h",
      r.foodSafety.disclaimer,
      r.audits.disclaimer,
    ])
      expect(text).toContain(x);
  });

  it("Team has the hours and Costs has the money, stock and events", async () => {
    const team = words(await page({ tab: "team" }));
    for (const x of [
      "100 h",
      "Budget 110 h · 91% of budget",
      "90 h",
      "90% of rota hours",
      "Open shifts",
      "2 h of training shifts",
      r.labour.visibility,
    ])
      expect(team).toContain(x);
    const costs = words(await page({ tab: "costs" }));
    for (const x of [
      "£100.00",
      "£9,000.00 forecast over 7 days",
      "500 covers forecast",
      "£1,500.00",
      "16.7%",
      "75%",
      "Budget £2,000.00",
      r.labour.perHourWorked,
      r.stock.disclaimer,
      r.events.note,
    ])
      expect(costs).toContain(x);
  });

  it("labour cost still needs two-step sign-in, and pay access", async () => {
    h.aal = "aal1";
    const locked = words(await page({ tab: "costs" }));
    expect(locked).toContain(r.labour.costVerify);
    expect(locked).not.toContain("£1,500.00");
    h.aal = "aal2";
    h.perms = ["reports.view"];
    const none = words(await page({ tab: "costs" }));
    expect(none).not.toContain("£1,500.00");
    expect(none).not.toContain(r.labour.costVerify);
    expect(none).not.toContain(r.stock.disclaimer);
  });

  it("the download covers everything whichever part is open, and dates keep the part", async () => {
    const html = await page({ tab: "food" });
    expect(html).toContain(
      'href="/app/x/reports/export?period=custom&amp;from=2026-12-01&amp;to=2026-12-07"',
    );
    expect(html).toContain('href="/app/x/reports/summary?period=30&amp;tab=food"');
    expect(html).toContain('<input type="hidden" name="tab" value="food"/>');
  });

  it("only offers the parts a business uses", async () => {
    h.modules = ["reporting", "tasks"];
    const html = await page({ tab: "costs" });
    expect(html).not.toContain("tab=costs");
    expect(words(html)).toContain("52 created");
  });

  it("a part that failed to load says so", async () => {
    h.data = { ...DATA, report_food_safety: { data: null, error: { code: "57014" } } };
    expect(words(await page({ tab: "food" }))).toContain(r.error.replace("'", "'"));
  });
});
