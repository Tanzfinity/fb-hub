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
const hidden = { data: null, error: "hidden" };
vi.mock("./data", () => ({
  loadPmsWindow: vi.fn(async () => ({ data: [pmsRow], error: null })),
  loadForecasts: vi.fn(async () => hidden),
  loadEventsToday: vi.fn(async () => hidden),
  loadShiftsToday: vi.fn(async () => hidden),
}));
const data = await import("./data");

const { DASHBOARD_CARDS } = await import("./registry");
const { KeyFiguresCard } = await import("./key-figures");
const { NeedsYouNowList } = await import("./needs-you-now-list");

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
      ["key_figures", "row1-main"],
      ["today_glance", "row1-side"],
      ["checks_week", "charts"],
      ["covers_week", "charts"],
      ["rooms_week", "charts"],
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
    for (const key of ["rooms_week", "covers_week", "checks_week", "food_safety", "calendar"])
      expect(visible(key, everything)).toBe(true);
    expect(visible("rooms_week", ws(["rota"], ["pms.view"]))).toBe(false);
    expect(visible("rooms_week", ws(["pms"], []))).toBe(false);
    expect(visible("covers_week", ws(["rota"], ["rota.view"]))).toBe(false);
    expect(visible("checks_week", ws(["reporting", "daily_operations"], ["rota.manage"]))).toBe(
      false,
    );
    expect(visible("food_safety", ws(["food_safety"], ["reports.view"]))).toBe(false);
    expect(visible("calendar", ws([], []))).toBe(false);
    expect(visible("key_figures", ws([], []))).toBe(false);
    expect(visible("needs_you_now", ws([], []))).toBe(true);
  });
});

describe("KeyFiguresCard", () => {
  it("shows only the hotel tile when only the hotel figures are allowed, with occupancy", async () => {
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["pms"], ["pms.view"])) }),
    );
    expect(html.match(/data-tile=/g)).toHaveLength(1);
    expect(html).toContain("Arrivals");
    expect(html).toContain("72% occupied");
    expect(html).toContain("Departures: <b");
  });

  it("says so when today's events cannot be read, beside the covers tile", async () => {
    vi.mocked(data.loadForecasts).mockResolvedValueOnce({ data: [], error: null });
    vi.mocked(data.loadEventsToday).mockResolvedValueOnce({ data: null, error: "failed" });
    const html = renderToStaticMarkup(
      await KeyFiguresCard({
        ctx: ctx(ws(["rota", "events"], ["rota.manage", "events.manage"])),
      }),
    );
    expect(html).toContain('data-tile="covers"');
    expect(html).toContain("Some key figures couldn&#x27;t be loaded");
  });

  it("never shows occupancy for all properties", async () => {
    const html = renderToStaticMarkup(
      await KeyFiguresCard({ ctx: ctx(ws(["pms"], ["pms.view"]), "all") }),
    );
    expect(html).not.toMatch(/\d+% occupied/);
    expect(html).toContain("35 rooms occupied");
  });
});

const labels: NeedsLabels = {
  title: "Needs you now",
  counts: "(9 open, 1 urgent)",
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
