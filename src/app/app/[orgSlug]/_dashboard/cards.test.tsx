import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import type { PermissionKey } from "@/core/permissions";
import type { ModuleKey } from "@/core/modules";
import type { NeedsLabels, NeedsRow } from "./needs-you-now-list";
import { CalendarView } from "./calendar-view";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
// StatTile reads its words with useTranslations; outside the app there is no provider.
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
// The header reads the person's background from the device cookie.
const cookieJar = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "fbhub-header-bg" && cookieJar.value ? { name, value: cookieJar.value } : undefined,
  }),
}));
// The saved choice is read from the account (tested in header-background.test.ts); here the
// loader is faked: a saved view when one is set, else the device cookie as the real one does.
const savedView = vi.hoisted(() => ({
  value: null as null | { selected: string; photoUrl: string | null },
}));
vi.mock("./header-background", async () => {
  const { parseHeaderBackground } = await import("@/components/brand/header-backgrounds");
  return {
    loadHeaderBackground: async (_ws: unknown, cookie: string | undefined) =>
      savedView.value ?? { selected: parseHeaderBackground(cookie), photoUrl: null },
  };
});
// The picker is a client component (router, dialog); here only what it was given matters.
vi.mock("./background-picker", () => ({
  BackgroundPicker: ({
    current,
    compact,
    canUpload,
  }: {
    current: string;
    compact?: boolean;
    canUpload: boolean;
  }) => (
    <button
      data-background-picker={current}
      data-compact={compact ? "yes" : "no"}
      data-can-upload={canUpload ? "yes" : "no"}
    />
  ),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
  getRequestConfig: (fn: unknown) => fn,
}));

const pmsRow = {
  location_id: "11111111-1111-4111-8111-111111111111",
  day: "2026-12-06",
  arrivals_rooms: 23,
  arrivals_guests: 40,
  departures_rooms: 18,
  departures_guests: 30,
  departures_left_rooms: 4,
  inhouse_rooms: 35,
  inhouse_guests: 60,
  occupancy_pct: 72.2,
  source: "practice",
  synced_at: "2026-12-06T06:00:00Z",
};
const hidden = { data: null, error: "hidden" as const };
vi.mock("./data", () => ({
  loadPmsWindow: vi.fn(async () => ({ data: [pmsRow], error: null })),
  loadForecasts: vi.fn(async () => hidden),
  loadEventsToday: vi.fn(async () => hidden),
  loadShiftsToday: vi.fn(async () => hidden),
  loadApprovals: vi.fn(async () => hidden),
  loadChecksToday: vi.fn(async () => hidden),
  loadHealth: vi.fn(async () => ({ data: [], error: null })),
}));
const data = await import("./data");

const item = (ref: string, severity: number) => ({
  kind: "task_overdue",
  base_severity: severity,
  severity,
  escalated: false,
  title: `Item ${ref}`,
  detail: "",
  due_at: null,
  link: "/",
  ref_id: ref,
  location_id: null,
  owner_id: null,
  owner_name: null,
  snoozed_until: null,
  snooze_note: null,
});
vi.mock("@/components/action-centre/action-list", async (orig) => ({
  ...(await orig<object>()),
  getActionItems: vi.fn(async () => [item("a", 1), item("b", 3)]),
}));
const actionList = await import("@/components/action-centre/action-list");

const { DASHBOARD_CARDS } = await import("./registry");
const { KeyFiguresCard } = await import("./key-figures");
const { KeyPrioritiesCard } = await import("./key-priorities");
const { TodaysPlanCard } = await import("./todays-plan");
const { CoversForecastCard } = await import("./week-charts");
const { NeedsYouNowList } = await import("./needs-you-now-list");
const { DashboardHeader } = await import("./header");
const { ManagerAssistantCard } = await import("./assistant-card");

function ws(modules: ModuleKey[], permissions: PermissionKey[], aal = "aal1"): Workspace {
  return {
    user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal, isAnonymous: false },
    organisation: { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: [] },
    membershipId: "m",
    role: { id: "r", key: "owner", name: "Owner" },
    permissions: new Set(permissions),
    enabledModules: new Set(modules),
    orgModules: new Set(modules),
    grantedModules: new Set(modules),
    plan: null,
    organisations: [],
    unreadCount: 0,
    assignedLocationIds: new Set(),
    departmentIds: new Set(),
    managedDepartmentIds: new Set(),
    wholePropertyLocationIds: new Set(),
  } as unknown as Workspace;
}

const property = { id: pmsRow.location_id, name: "Oakmere House" };
const scope = (mode: "one" | "all"): PropertyScope => ({
  mode,
  current: property,
  properties: [property, { id: "22222222-2222-4222-8222-222222222222", name: "Brasserie" }],
  locationIds:
    mode === "one" ? [property.id] : [property.id, "22222222-2222-4222-8222-222222222222"],
});
const ctx = (w: Workspace, mode: "one" | "all" = "one") => ({
  ws: w,
  scope: scope(mode),
  today: "2026-12-06",
  month: "2026-12",
  query: {},
});
const visible = (key: string, w: Workspace) =>
  DASHBOARD_CARDS.find((c) => c.key === key)!.visible(ctx(w));

describe("DASHBOARD_CARDS", () => {
  it("lists the cards in the approved order and slots", () => {
    expect(DASHBOARD_CARDS.map((c) => [c.key, c.slot])).toEqual([
      ["header", "head"],
      ["assistant", "assistant"],
      ["health", "kpi-main"],
      ["key_figures", "kpi-side"],
      ["priorities", "plan-main"],
      ["plan", "plan-side"],
      ["health_areas", "insight-main"],
      ["covers_forecast", "insight-side"],
      ["today_glance", "charts"],
      ["checks_week", "charts"],
      ["rooms_week", "charts"],
      ["last_week", "wide"],
      ["needs_you_now", "wide"],
      ["calendar", "row4-main"],
      ["food_safety", "row4-side"],
      ["more", "more"],
    ]);
  });

  it("hides each card without its module or permission", () => {
    const everything = ws(
      ["pms", "rota", "reporting", "daily_operations", "food_safety", "events"],
      ["pms.view", "rota.manage", "rota.view", "reports.view"],
    );
    for (const key of [
      "rooms_week",
      "covers_forecast",
      "checks_week",
      "food_safety",
      "calendar",
      "last_week",
    ])
      expect(visible(key, everything)).toBe(true);
    expect(visible("last_week", ws(["reporting"], ["rota.manage"]))).toBe(false);
    expect(visible("rooms_week", ws(["rota"], ["pms.view"]))).toBe(false);
    expect(visible("rooms_week", ws(["pms"], []))).toBe(false);
    expect(visible("covers_forecast", ws(["rota"], ["rota.view"]))).toBe(false);
    expect(visible("checks_week", ws(["reporting", "daily_operations"], ["rota.manage"]))).toBe(
      false,
    );
    expect(visible("food_safety", ws(["food_safety"], ["reports.view"]))).toBe(false);
    expect(visible("calendar", ws([], []))).toBe(false);
    // The KPI row always shows: a figure the person cannot see says so in words.
    expect(visible("key_figures", ws([], []))).toBe(true);
    expect(visible("health", ws([], []))).toBe(true);
    expect(visible("priorities", ws([], []))).toBe(true);
    expect(visible("needs_you_now", ws([], []))).toBe(true);
    // Today's Plan needs one of its sources; the by-area panel one of its areas.
    expect(visible("plan", ws([], []))).toBe(false);
    expect(visible("plan", ws(["daily_operations"], []))).toBe(true);
    expect(visible("plan", ws(["rota"], ["rota.view"]))).toBe(true);
    expect(visible("plan", ws(["events"], ["events.manage"]))).toBe(true);
    expect(visible("health_areas", ws([], []))).toBe(false);
    expect(visible("health_areas", ws(["maintenance"], []))).toBe(true);
  });
});

/** The markup of one KPI tile. */
const tileOf = (html: string, key: string) => {
  const start = html.lastIndexOf("<", html.indexOf(`data-tile="${key}"`));
  const next = html.indexOf("data-tile=", start + 20);
  return html.slice(start, next === -1 ? undefined : html.lastIndexOf("<", next));
};
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ");

describe("KeyFiguresCard", () => {
  it("shows the four board tiles in order: Arrivals, Departures, Covers, On Shift", async () => {
    const html = renderToStaticMarkup(await KeyFiguresCard({ ctx: ctx(ws([], [])) }));
    const keys = [...html.matchAll(/data-tile="([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(["arrivals", "departures", "covers", "onShift"]);
  });

  it("rooms tile shows Not connected when PMS is off, with no digit and no Set up link", async () => {
    vi.mocked(data.loadPmsWindow).mockResolvedValueOnce(hidden);
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["rota"], ["pms.manage"])) }),
    );
    for (const key of ["arrivals", "departures"]) {
      const tile = tileOf(html, key);
      expect(tile).toContain("Not connected");
      expect(textOf(tile)).not.toMatch(/\d/);
      expect(tile).not.toContain("settings/integrations");
    }
  });

  it("shows today's hotel figures when the PMS gate is open, linking to Today", async () => {
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["pms"], ["pms.view"])) }),
    );
    expect(tileOf(html, "arrivals")).toMatch(/tabular-nums[^"]*">23<\/span>/);
    expect(tileOf(html, "departures")).toMatch(/tabular-nums[^"]*">18<\/span>/);
    expect(tileOf(html, "arrivals")).toMatch(/^<a[^>]*href="\/app\/x\/today"/);
  });

  it("offers Set up to PMS managers when the gate is open but there are no figures today", async () => {
    vi.mocked(data.loadPmsWindow).mockResolvedValueOnce({ data: [], error: null });
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["pms"], ["pms.manage"])) }),
    );
    const tile = tileOf(html, "arrivals");
    expect(tile).toContain("Not connected");
    expect(tile).toContain('href="/app/x/settings/integrations"');
    // No link inside a link: the tile itself is not a link when it holds Set up.
    expect(html).not.toMatch(/<a[^>]*data-tile="arrivals"/);
  });

  it("labels covers as a forecast, and says No data without one", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({
      data: [{ location_id: "l1", day: "2026-12-06", covers: 138 }],
      error: null,
    });
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["rota"], ["rota.manage"])) }),
    );
    expect(tileOf(html, "covers")).toContain("(forecast)");
    expect(tileOf(html, "covers")).toMatch(/tabular-nums[^"]*">138<\/span>/);
    const none = renderToStaticMarkup(await KeyFiguresCard({ ctx: ctx(ws([], [])) }));
    expect(tileOf(none, "covers")).toContain("No data");
    expect(textOf(tileOf(none, "covers"))).not.toMatch(/\d/);
  });

  it("shows On Shift as on now / rostered, with the words for screen readers", async () => {
    vi.mocked(data.loadShiftsToday).mockResolvedValueOnce({
      data: {
        now: "2026-12-06T12:00:00Z",
        timeOn: false,
        shifts: [
          {
            id: "s1",
            membership_id: "m1",
            starts_at: "2026-12-06T09:00:00Z",
            ends_at: "2026-12-06T17:00:00Z",
          },
          {
            id: "s2",
            membership_id: "m2",
            starts_at: "2026-12-06T18:00:00Z",
            ends_at: "2026-12-06T23:00:00Z",
          },
        ],
        entries: [],
        openBreaks: new Set(),
        onLeave: new Set(),
      },
      error: null,
    });
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["rota"], ["rota.view"])) }),
    );
    const tile = tileOf(html, "onShift");
    expect(tile).toContain("1 / 2");
    expect(tile).toContain("1 on now of 2 rostered today");
  });

  it("says Unavailable when a read failed, never a number", async () => {
    vi.mocked(data.loadPmsWindow).mockResolvedValueOnce({ data: null, error: "failed" });
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["pms"], ["pms.view"])) }),
    );
    expect(tileOf(html, "arrivals")).toContain("Unavailable");
  });
});

describe("KeyPrioritiesCard", () => {
  it("shows the top three Action Centre items, each linking to its item, with the count line", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(
      ["a", "b", "c", "d"].map((r, i) => ({ ...item(r, i === 0 ? 1 : 3), link: `/tasks/${r}` })),
    );
    const html = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], [])) }));
    expect(html).toMatch(/<span class="max-md:hidden">Key Priorities<\/span>/);
    expect(html).toMatch(/<a[^>]*href="\/app\/x\/actions"[^>]*>4 actions need your attention<\/a>/);
    expect(html.match(/data-priority/g)).toHaveLength(3);
    for (const r of ["a", "b", "c"]) expect(html).toContain(`href="/app/x/tasks/${r}"`);
    expect(html).not.toContain("/app/x/tasks/d");
    // Landing style: the short list ends with "See more (n)" into the Action Centre.
    expect(html).toMatch(/<a class="[^"]*\smax-md:hidden" href="\/app\/x\/actions">See more \(1\)/);
    // Phones (board APP5): "Needs you", two rows, and See more counts the rest.
    expect(html).toMatch(/<a class="[^"]*\smd:hidden" href="\/app\/x\/actions">See more \(2\)/);
    const rows = [...html.matchAll(/<li[^>]*data-priority[^>]*>/g)].map((m) => m[0]);
    expect(rows.slice(0, 2).every((r) => !r.includes("max-md:hidden"))).toBe(true);
    expect(rows[2]).toContain("max-md:hidden");
    expect(rows[2]).toMatch(/max-md:hidden before:bg-primary/);
    expect(html).toMatch(/<span class="md:hidden">Needs you<\/span>/);
  });

  it("marks each row with the board's blue left edge", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce([item("a", 1)]);
    const html = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], [])) }));
    expect(html).toMatch(/<li[^>]*data-priority[^>]*class="[^"]*before:bg-primary/);
  });

  it("links the count to every property's items in All properties", async () => {
    const html = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], []), "all") }));
    expect(html).toContain('href="/app/x/actions?scope=all"');
  });

  it("says so in words when nothing needs the person", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce([]);
    const html = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], [])) }));
    expect(html).toContain("Nothing needs your attention right now");
    expect(html).not.toContain("data-priority");
    // The count line does not repeat it: it is the way into the Action Centre.
    expect(html).toMatch(/<a[^>]*href="\/app\/x\/actions"[^>]*>Open the Action Centre<\/a>/);
  });

  it("says the list could not be loaded instead of showing nothing", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(null);
    const html = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], [])) }));
    expect(html).toContain("couldn&#x27;t be loaded");
    expect(textOf(html)).not.toMatch(/\d+ actions?/);
  });

  it("keeps the Action Centre link when the list could not be read", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(null);
    const html = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], [])) }));
    expect(html).toMatch(/<a[^>]*href="\/app\/x\/actions"[^>]*>Open the Action Centre<\/a>/);
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(null);
    const all = renderToStaticMarkup(await KeyPrioritiesCard({ ctx: ctx(ws([], []), "all") }));
    expect(all).toContain('href="/app/x/actions?scope=all"');
  });
});

describe("TodaysPlanCard", () => {
  it("lists timed checks and links View calendar to the Overview calendar when it shows", async () => {
    vi.mocked(data.loadChecksToday).mockResolvedValueOnce({
      data: [
        {
          template_id: "t1",
          template_name: "Opening checks",
          category: "opening",
          location_id: pmsRow.location_id,
          location_name: "Kitchen",
          due_time: "10:00:00",
          run_id: null,
          run_status: "completed",
          is_overdue: false,
          version_id: "v",
        },
      ],
      error: null,
    });
    const html = renderToStaticMarkup(
      await TodaysPlanCard({ ctx: ctx(ws(["daily_operations", "rota"], ["rota.view"])) }),
    );
    expect(html).toMatch(/<h2[^>]*>Today&#x27;s Plan<\/h2>/);
    expect(html).toContain("10:00");
    expect(html).toContain("Opening checks");
    expect(html).toContain('aria-label="Done"');
    expect(html).toContain('href="/app/x/checklists"');
    expect(html).toContain('href="#overview-calendar"');
  });

  it("shows the next 3 and links See more to Today", async () => {
    const check = (i: number) => ({
      template_id: `t${i}`,
      template_name: `Check ${i}`,
      category: "opening",
      location_id: pmsRow.location_id,
      location_name: "Kitchen",
      due_time: `1${i}:00:00`,
      run_id: null,
      run_status: null,
      is_overdue: false,
      version_id: "v",
    });
    vi.mocked(data.loadChecksToday).mockResolvedValueOnce({
      data: [1, 2, 3, 4, 5].map(check),
      error: null,
    });
    const html = renderToStaticMarkup(
      await TodaysPlanCard({ ctx: ctx(ws(["daily_operations", "rota"], ["rota.view"])) }),
    );
    const rows = [...html.matchAll(/<li[^>]*data-plan="check"[^>]*>/g)].map((m) => m[0]);
    expect(rows).toHaveLength(3);
    expect(rows[2]).toContain("max-md:hidden");
    expect(html).toMatch(/<a class="[^"]*\smax-md:hidden" href="\/app\/x\/today">See more \(2\)/);
    expect(html).toMatch(/<a class="[^"]*\smd:hidden" href="\/app\/x\/today">See more \(3\)/);
    expect(html).not.toMatch(/2 more/);
    // The calendar link is marked so phones hide it when the calendar card is off there.
    expect(html).toMatch(/<a[^>]*data-calendar-link/);
  });

  it("leaves View calendar out when the calendar is not on the Overview", async () => {
    const html = renderToStaticMarkup(
      await TodaysPlanCard({ ctx: ctx(ws(["daily_operations"], [])) }),
    );
    expect(html).not.toContain("#overview-calendar");
    expect(html).toContain("Nothing timed for today");
  });
});

describe("CoversForecastCard", () => {
  const forecastWs = ws(["rota"], ["rota.manage"]);

  it("covers chart is daily, never hourly: the x labels are weekday names", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({
      data: [
        { location_id: "l1", day: "2026-12-06", covers: 80 },
        { location_id: "l1", day: "2026-12-07", covers: 58 },
        { location_id: "l1", day: "2026-12-12", covers: 140 },
      ],
      error: null,
    });
    const html = renderToStaticMarkup(await CoversForecastCard({ ctx: ctx(forecastWs) }));
    expect(html).toContain("Covers Forecast");
    const labels = [...html.matchAll(/<text[^>]*text-anchor="middle"[^>]*>([^<]+)<\/text>/g)].map(
      (m) => m[1],
    );
    expect(labels).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    expect(html).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it("shows the week's total", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({
      data: [
        { location_id: "l1", day: "2026-12-06", covers: 80 },
        { location_id: "l2", day: "2026-12-07", covers: 58 },
      ],
      error: null,
    });
    const html = renderToStaticMarkup(await CoversForecastCard({ ctx: ctx(forecastWs) }));
    expect(textOf(html).replace(/\s+/g, " ")).toContain("Total: 138");
  });

  it("missing day renders differently from zero", async () => {
    // Sunday is a real 0; Monday to Saturday have no forecast.
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({
      data: [
        { location_id: "l1", day: "2026-12-06", covers: 0 },
        { location_id: "l1", day: "2026-12-07", covers: null },
      ],
      error: null,
    });
    const html = renderToStaticMarkup(await CoversForecastCard({ ctx: ctx(forecastWs) }));
    // The real 0 is a visible baseline bar; each missing day is a muted dash instead.
    const bars = [...html.matchAll(/<rect[^>]*data-bar[^>]*>/g)].map((m) => m[0]);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatch(/height="2"/);
    expect(html.match(/data-missing/g)).toHaveLength(6);
    // In words too: the summary and the table say "No forecast", never 0, for a missing day.
    expect(html).toMatch(/aria-label="[^"]*Sun \(Today\) 0, Mon No forecast/);
    expect(html).toMatch(/<td[^>]*>No forecast<\/td>/);
  });

  it("total states how many days are forecast when some are missing", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({
      data: [
        { location_id: "l1", day: "2026-12-06", covers: 80 },
        { location_id: "l1", day: "2026-12-07", covers: 58 },
      ],
      error: null,
    });
    const html = renderToStaticMarkup(await CoversForecastCard({ ctx: ctx(forecastWs) }));
    expect(textOf(html).replace(/\s+/g, " ")).toContain("Total: 138 (2 of 7 days forecast)");
  });

  it("total has no qualifier when all days are forecast", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({
      data: ["06", "07", "08", "09", "10", "11", "12"].map((d) => ({
        location_id: "l1",
        day: `2026-12-${d}`,
        covers: 10,
      })),
      error: null,
    });
    const html = renderToStaticMarkup(await CoversForecastCard({ ctx: ctx(forecastWs) }));
    expect(textOf(html).replace(/\s+/g, " ")).toContain("Total: 70");
    expect(html).not.toContain("days forecast");
  });

  it("shows No covers forecast set without a forecast, and no total", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({ data: [], error: null });
    const html = renderToStaticMarkup(await CoversForecastCard({ ctx: ctx(forecastWs) }));
    expect(html).toContain("No covers forecast set");
    expect(html).not.toContain("Total:");
    expect(html).not.toContain("<svg");
  });

  it("is hidden without the covers gate", async () => {
    expect(await CoversForecastCard({ ctx: ctx(ws([], [])) })).toBeNull();
  });
});

const labels: NeedsLabels = {
  title: "Open items",
  status: "Open or snoozed",
  open: "Open",
  snoozed: "Snoozed",
  areas: "Area",
  all: "All",
  areaNames: {
    food_safety: "Food safety",
    rota: "Rota and time",
    work: "Tasks and issues",
    people: "Team",
  },
  search: "Search by item, person or property",
  sort: "Sort",
  mostUrgent: "Most urgent first",
  dueSoonest: "Due soonest",
  newTask: "New task",
  item: "Item",
  property: "Property",
  area: "Area",
  due: "Due",
  owner: "Owner",
  priority: "Priority",
  action: "Open",
  openItem: {},
  overdue: "Overdue",
  seeAll: "See all in the Action Centre",
  empty: "Nothing needs your attention right now.",
  emptyHint: "",
  snoozedEmpty: "Nothing is snoozed.",
  noMatch: "Nothing matches.",
};
const row = (i: number, v: Partial<NeedsRow> = {}): NeedsRow => ({
  id: `r${i}`,
  href: `/app/x/tasks/${i}`,
  icon: "task_overdue",
  tone: "accent",
  title: `Item ${i}`,
  subtitle: "Overdue task",
  property: "Oakmere House",
  area: "work",
  areaLabel: "Tasks and issues",
  due: null,
  dueLabel: "",
  overdue: false,
  owner: "Unassigned",
  severity: 3,
  severityLabel: "To do",
  ...v,
});

describe("NeedsYouNowList", () => {
  const open = [
    row(0, {
      severity: 1,
      severityLabel: "Critical",
      tone: "danger",
      overdue: true,
      due: "2026-12-06T10:00:00Z",
      dueLabel: "10:00",
    }),
    ...Array.from({ length: 9 }, (_, i) => row(i + 1)),
  ];
  const html = renderToStaticMarkup(
    <NeedsYouNowList
      open={open}
      snoozed={[row(20)]}
      counts={{
        open: 10,
        snoozed: 1,
        byArea: {
          open: { food_safety: 0, rota: 0, work: 10, people: 0 },
          snoozed: { food_safety: 0, rota: 0, work: 1, people: 0 },
        },
      }}
      labels={labels}
      newTaskHref="/app/x/tasks"
      seeAllHref="/app/x/actions"
    />,
  );

  it("titles the list Open items, without repeating the counts the hero and tabs give", () => {
    expect(html).toMatch(/<h2[^>]*>Open items<\/h2>/);
  });

  it("has Open and Snoozed tabs with counts", () => {
    expect(html).toContain('role="tablist"');
    expect(html).toMatch(/role="tab"[^>]*>Open<span[^>]*><span class="sr-only"> \(<\/span>10/);
    expect(html).toMatch(/>Snoozed<span[^>]*><span class="sr-only"> \(<\/span>1</);
  });

  it("shows at most 8 rows, with the priority word and 'Overdue'", () => {
    expect(html.match(/data-row/g)).toHaveLength(8);
    expect(html).toContain("Critical");
    expect(html).toMatch(/Overdue<!-- --> <!-- -->10:00|Overdue 10:00/);
  });

  it("labels the search box", () => {
    const id = html.match(/<input [^>]*type="search"[^>]*>/)?.[0].match(/id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`for="${id}"`);
    expect(html).toContain("Search by item, person or property");
  });
});

describe("NeedsYouNowList rows", () => {
  const html = renderToStaticMarkup(
    <NeedsYouNowList
      open={[row(0, { severity: 1, severityLabel: "Critical", tone: "danger" }), row(1)]}
      snoozed={[]}
      counts={{
        open: 2,
        snoozed: 0,
        byArea: {
          open: { food_safety: 0, rota: 0, work: 2, people: 0 },
          snoozed: { food_safety: 0, rota: 0, work: 0, people: 0 },
        },
      }}
      labels={labels}
      newTaskHref="/app/x/tasks"
      seeAllHref="/app/x/actions"
    />,
  );

  it("draws no lines between rows", () => {
    const rows = html.match(/<tr[^>]*data-row[^>]*>.*?<\/tr>/g) ?? [];
    expect(rows.length).toBe(2);
    for (const r of rows) expect(r).not.toMatch(/class="[^"]*\bborder-b(?![-\w])/);
    expect(html).not.toContain("divide-y");
  });

  it("shows Critical as a soft red pill (Option A)", () => {
    expect(html).toMatch(/<span class="[^"]*bg-danger-tint text-danger[^"]*">Critical<\/span>/);
  });
});

describe("DashboardHeader", () => {
  it("greets the person by first name on the desktop band and on the phone", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(html.match(/Good (morning|afternoon|evening), Priya\./g)).toHaveLength(1);
    // The desktop hero draws the name in the gradient (board APP1).
    expect(html).toMatch(
      /Good (morning|afternoon|evening), <span data-gradient-word="true"[^>]*>Priya\.<\/span>/,
    );
  });

  it("puts the Manager Assistant's summary, buttons and Practice line in the hero when its card is on the layout", async () => {
    const html = renderToStaticMarkup(
      await DashboardHeader({
        ctx: { ...ctx(ws(["assistant"], ["assistant.ask"])), heroAssistant: true },
      }),
    );
    const hero = html.slice(html.indexOf("data-overview-hero"));
    expect(hero).toContain("/assistant");
    expect(hero).toContain("Practice mode · You decide. Nothing is sent or changed without you.");
    expect(hero).toMatch(/items need you now/);
  });

  it("shows the clear-glass Coming up today panel in the hero", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    const hero = html.slice(html.indexOf("data-overview-hero"));
    expect(hero).toContain("Coming up today");
    expect(hero).toContain("Your next steps");
  });

  it("on phones: a light greeting (no navy hero) with the day, date and property", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(html).not.toContain("data-phone-hero");
    const phone = html.match(/<div[^>]*data-phone-overview[^>]*>/)?.[0] ?? "";
    expect(phone).toContain("md:hidden");
    expect(phone).not.toContain("bg-sidebar");
    expect(html).toMatch(
      /data-overview-date[^>]*>(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) \d{2}\/\d{2}</,
    );
    expect(html).toMatch(/<h1[^>]*>Good (morning|afternoon|evening), Priya\.<\/h1>/);
  });

  it("on phones, the property name opens the property picker when there are several", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    const phone = html.slice(
      html.indexOf("data-phone-overview"),
      html.indexOf("data-overview-hero"),
    );
    expect(phone).toMatch(/<select[^>]*name="propertyId"/);
    expect(phone).toContain("Brasserie");
  });

  it("on phones, the greeting has no area tiles (minimal manager phone, board MP1)", async () => {
    const html = renderToStaticMarkup(
      await DashboardHeader({ ctx: ctx(ws(["rota", "tasks"], ["rota.view"])) }),
    );
    const phone = html.slice(
      html.indexOf("data-phone-overview"),
      html.indexOf("data-overview-hero"),
    );
    expect(phone).not.toContain('aria-label="Business areas"');
    expect(phone).not.toContain("data-area-tile");
  });

  it("draws the default background (Aurora) on the desktop band when none was chosen", async () => {
    cookieJar.value = undefined;
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(html).not.toContain("-phone.svg");
    expect(html).toMatch(
      /<div[^>]*aria-hidden="true"[^>]*class="[^"]*hidden[^"]*md:block[^"]*"[^>]*style="[^"]*aurora-wide\.svg/,
    );
  });

  it("draws the background the person chose, and ignores an unknown value", async () => {
    cookieJar.value = "skyline";
    const chosen = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(chosen).toContain("/backgrounds/skyline-wide.svg");
    expect(chosen).not.toContain("aurora");
    cookieJar.value = "../secret";
    const unknown = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(unknown).toContain("/backgrounds/aurora-wide.svg");
    expect(unknown).not.toContain("secret");
    cookieJar.value = undefined;
  });

  it("offers everyone the background picker on the desktop band (phones show no scene)", async () => {
    cookieJar.value = "tide";
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(html).not.toContain('data-compact="yes"');
    expect(html).toContain('data-background-picker="tide" data-compact="no"');
    expect(html.match(/data-can-upload="yes"/g)).toHaveLength(1);
    cookieJar.value = undefined;
  });

  it("draws the person's saved photo under the navy shade on the desktop band", async () => {
    cookieJar.value = "tide";
    savedView.value = { selected: "photo", photoUrl: "https://signed.test/p.jpg?token=t" };
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    savedView.value = null;
    cookieJar.value = undefined;
    expect(
      html.match(/linear-gradient[^"]*url\(&quot;https:\/\/signed\.test\/p\.jpg\?token=t&quot;\)/g),
    ).toHaveLength(1);
    expect(html).not.toContain("/backgrounds/");
    expect(html).toContain('data-background-picker="photo"');
  });

  it("leaves the Ask Manager Assistant entry to the Manager Assistant card", async () => {
    // The pill moved to the card (N3.1), which has the same gate.
    const html = renderToStaticMarkup(
      await DashboardHeader({ ctx: ctx(ws(["assistant"], ["assistant.ask"])) }),
    );
    expect(html).not.toContain("/assistant");
  });

  it("keeps the dashboard settings link for people who manage the organisation", async () => {
    const withIt = renderToStaticMarkup(
      await DashboardHeader({ ctx: ctx(ws([], ["org.manage"])) }),
    );
    expect(withIt).toContain('href="/app/x/settings#dashboard"');
    const without = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(without).not.toContain("settings#dashboard");
  });

  it("puts Change background and the dashboard settings above the hero, not inside it", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], ["org.manage"])) }));
    const controls = html.slice(
      html.indexOf("data-overview-controls"),
      html.indexOf("data-overview-hero"),
    );
    expect(controls).toContain("data-background-picker");
    expect(controls).toContain('href="/app/x/settings#dashboard"');
    const hero = html.slice(html.indexOf("data-overview-hero"));
    expect(hero).not.toContain("data-background-picker");
    expect(hero).not.toContain("settings#dashboard");
  });

  it("leaves the count to the Needs you now card: no count sentence under the greeting", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(html).not.toContain("open in the Action Centre");
  });

  it("shows the date on the phone greeting and on the desktop greeting card (FINAL-dashboard board)", async () => {
    const html = renderToStaticMarkup(await DashboardHeader({ ctx: ctx(ws([], [])) }));
    expect(html.match(/data-overview-date/g)).toHaveLength(2);
    expect(html).not.toContain("<time");
  });
});

describe("ManagerAssistantCard", () => {
  const assistantWs = (modules: ModuleKey[] = ["assistant"], perms: PermissionKey[] = []) =>
    ws(modules, ["assistant.ask", ...perms]);

  it("is shown only when the Assistant is in the menu", () => {
    expect(visible("assistant", assistantWs())).toBe(true);
    expect(visible("assistant", ws([], ["assistant.ask"]))).toBe(false);
    expect(visible("assistant", ws(["assistant"], []))).toBe(false);
  });

  it("shows the title, the AI chip and the Practice mode label", async () => {
    const html = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(html).toContain("Manager Assistant");
    expect(html).toMatch(/<span aria-hidden="true"[^>]*>AI<\/span>/);
    expect(html).toContain("Practice mode");
  });

  it("builds its summary from the real Needs you now count", async () => {
    const html = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(html).toContain("2 items need you now.");
    expect(html).not.toContain("approval");
  });

  it("adds the approvals count when the person approves", async () => {
    vi.mocked(data.loadApprovals).mockResolvedValueOnce({ data: 1, error: null });
    const html = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(html).toContain("1 approval is waiting for you.");
  });

  it("falls back to a plain offer when the items could not be read", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(null);
    const html = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(html).not.toMatch(/\d+ items? needs?/);
    expect(html).toContain("Ask about your records");
  });

  it("offers a briefing in the fallback only to people who have Briefings", async () => {
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(null);
    const without = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(without).toContain("Ask about your records");
    expect(without.toLowerCase()).not.toContain("briefing");
    vi.mocked(actionList.getActionItems).mockResolvedValueOnce(null);
    const withIt = renderToStaticMarkup(
      await ManagerAssistantCard({ ctx: ctx(assistantWs(["assistant", "briefings"])) }),
    );
    expect(withIt).toContain("get today&#x27;s full briefing");
  });

  it("opens the Briefing when the person has Briefings, and still offers the Assistant", async () => {
    const html = renderToStaticMarkup(
      await ManagerAssistantCard({ ctx: ctx(assistantWs(["assistant", "briefings"])) }),
    );
    expect(html).toMatch(/<a[^>]*href="\/app\/x\/briefings"[^>]*>.*Open Briefing/);
    const ask = html.match(/<a[^>]*href="\/app\/x\/assistant"[^>]*>/)?.[0] ?? "";
    expect(ask).toContain("glass-button");
    expect(ask).not.toContain("bg-hero");
    expect(html).toContain("Ask Manager Assistant");
  });

  it("opens the Assistant when the person has no Briefings", async () => {
    const html = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(html).not.toContain("/briefings");
    expect(html).not.toContain("Open Briefing");
    expect(html).toMatch(/<a[^>]*href="\/app\/x\/assistant"/);
  });

  it("has no microphone (voice is a later stage)", async () => {
    const html = renderToStaticMarkup(await ManagerAssistantCard({ ctx: ctx(assistantWs()) }));
    expect(html.toLowerCase()).not.toContain("voice");
    expect(html.toLowerCase()).not.toContain("mic");
  });
});

describe("calendar count badge", () => {
  it("can grow for a two-digit count (no fixed size, minimum width only)", () => {
    const html = renderToStaticMarkup(
      <CalendarView
        weeks={[
          [
            {
              day: "2026-12-07",
              dayNumber: 7,
              inMonth: true,
              isToday: true,
              count: 12,
              ariaLabel: "07/12/2026, 12 items",
            },
          ],
        ]}
        days={{}}
        initialDay="2026-12-07"
        weekdays={[{ short: "Mon", long: "Monday" }]}
        gridLabel="Calendar"
      />,
    );
    const badge = html.match(/<span[^>]*class="([^"]*)"[^>]*>12<\/span>/);
    expect(badge).not.toBeNull();
    const classes = badge![1].split(/\s+/);
    expect(classes).toContain("min-w-4.5");
    expect(classes).toContain("h-4.5");
    expect(classes).toContain("px-1");
    expect(classes.some((c) => c.startsWith("size-"))).toBe(false);
  });
});
