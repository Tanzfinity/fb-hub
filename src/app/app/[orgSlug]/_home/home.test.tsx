import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_SETUP_STEPS } from "@/core/setup-steps";
import messages from "@/messages/en-GB.json";
import { drawn } from "@/test/drawn";
import { figureHref } from "./band-links";

/**
 * The real new Home (design 2026-12-23, section 5) with every read answered by the test. The Action
 * Centre is the slowest read (14 to 35 seconds live on 22/12/2026): while it is still coming,
 * everything that does not show its items must be there and nothing may claim a number.
 */
const h = vi.hoisted(() => ({
  items: (() => new Promise(() => {})) as () => Promise<unknown>,
  level: "management",
  off: [] as string[],
  pref: {} as Record<string, unknown>,
  asked: [] as string[],
  setupDone: true,
  widgets: [] as string[],
  fail: [] as string[],
  briefings: { data: [], error: null } as { data: unknown; error: unknown },
}));

vi.mock("server-only", () => ({}));
vi.mock("next-intl", async (orig) => ({
  ...(await orig<object>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "app" }),
  getRequestConfig: (fn: unknown) => fn,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (orig) => ({
  ...(await orig<object>()),
  useRouter: () => ({ refresh() {}, push() {}, prefetch() {} }),
  usePathname: () => "/app/x",
}));
/** Today's briefings, whatever is asked of them. */
const briefings = () => {
  const q: Record<string, unknown> = {};
  for (const f of ["select", "eq", "is", "order"]) q[f] = () => q;
  q.limit = async () => h.briefings;
  return q;
};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => briefings(),
    rpc: async (fn: string) => ({
      data: fn === "setup_progress" ? setupProgress(h.setupDone) : null,
      error: null,
    }),
  }),
  afterOtherCalls: async () => {},
}));
vi.mock("@/components/action-centre/action-list", async (orig) => ({
  ...(await orig<object>()),
  getActionItems: () => {
    return h.items();
  },
}));
vi.mock("@/components/approvals/approvals", () => ({
  getPendingLeave: async () => [{ id: "l1", typeName: "Time off in lieu" }],
}));
const property = { id: "p1", name: "Oakmere House" };
vi.mock("@/core/tenancy", async (orig) => {
  const { MODULE_KEYS } = await import("@/core/modules");
  const { PERMISSIONS } = await import("@/core/permissions");
  return {
    ...(await orig<object>()),
    getWorkspace: async () => ({
      user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal: "aal1", isAnonymous: false },
      organisation: { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: h.widgets },
      membershipId: "m",
      role: { id: "r", key: "owner", name: "Owner" },
      permissions: new Set(PERMISSIONS),
      enabledModules: new Set(MODULE_KEYS.filter((k) => !h.off.includes(k))),
      orgModules: new Set(MODULE_KEYS),
      grantedModules: new Set(MODULE_KEYS),
      organisations: [],
      unreadCount: 0,
      workspaceLevel: h.level,
      assignedLocationIds: [],
      departmentIds: new Set(),
      managedDepartmentIds: new Set(),
      wholePropertyLocationIds: new Set(),
    }),
  };
});
vi.mock("@/core/properties", async (orig) => ({
  ...(await orig<object>()),
  getPropertyScope: async () => ({
    mode: "one",
    current: property,
    properties: [property],
    locationIds: ["p1"],
  }),
}));
vi.mock("@/core/workspace-prefs", async (orig) => ({
  ...(await orig<object>()),
  getTemplate: async (_: unknown, s: string) => {
    h.asked.push(s);
    return { doc: null, mandatoryKeys: [], source: null };
  },
  getPreference: async (_: unknown, s: string) => {
    h.asked.push(s);
    return h.pref[s] ?? null;
  },
}));
vi.mock("../_dashboard/header-background", () => ({
  loadHeaderBackground: async () => ({ selected: "aurora", photoUrl: null }),
}));
vi.mock("../_dashboard/background-picker", () => ({ BackgroundPicker: () => null }));
vi.mock("@/components/workspace/customise-board", () => ({
  CustomiseBoard: (p: { surface: string; cards: unknown; children: ReactNode }) => (
    <div data-surface={p.surface} data-cards={JSON.stringify(p.cards)}>
      {p.children}
    </div>
  ),
  CustomiseButton: () => <button>Customise</button>,
  CustomiseEditor: () => null,
}));
vi.mock("@/components/help/page-help", () => ({
  PageHelp: ({ guide }: { guide?: string }) => <span data-page-help-stub={guide ?? "by path"} />,
}));
vi.mock("@/components/app-shell/needs-from-page", () => ({ NeedsFromPage: () => null }));
const MENUS = ["operations", "fnb", "events", "rooms", "spa", "people", "safety", "reports"];
vi.mock("@/components/app-shell/workspace-menus", () => ({
  loadMenus: async () => ({
    base: "/app/x",
    scope: null,
    menus: MENUS.map((key) => ({ key, label: `Menu ${key}`, columns: [] })),
  }),
}));
vi.mock("@/core/people", async (orig) => ({
  ...(await orig<object>()),
  listTeam: async () => [
    { membershipId: "a", name: "Rhys Lewis" },
    { membershipId: "b", name: "Kofi Phillips" },
    { membershipId: "c", name: "Anna Nowak" },
  ],
}));
// Cards that never touch the items and need a database of their own.
vi.mock("../_dashboard/more-for-today", async (orig) => ({
  ...(await orig<object>()),
  MoreForToday: () => <h2>More for today</h2>,
}));
vi.mock("../_dashboard/last-week-card", () => ({ LastWeekCard: () => <h2>Last week</h2> }));
vi.mock("../_dashboard/calendar-card", () => ({ CalendarCard: () => <h2>Calendar</h2> }));
vi.mock("../_dashboard/data", async (orig) => {
  const failed = async () => ({ data: null, error: "failed" });
  const real = await orig<Record<string, unknown>>();
  const loaders = Object.keys(real).filter((k) => k.startsWith("load"));
  return {
    ...real,
    ...Object.fromEntries(loaders.map((k) => [k, failed])),
    loadApprovals: async () => ({ data: 7, error: null }),
    loadChecksToday: async () =>
      h.fail.includes("checks")
        ? failed()
        : {
            data: [
              {
                template_id: "t",
                template_name: "Kitchen closing checks",
                location_id: "p1",
                location_name: "Oakmere House",
                due_time: "22:00:00",
                run_status: null,
              },
            ],
            error: null,
          },
    loadEventsToday: async () => ({
      data: [
        {
          id: "e",
          title: "Private dining",
          starts_at: "2026-12-23T19:30:00Z",
          guests: 12,
          final_guests: null,
        },
      ],
      error: null,
    }),
    loadForecasts: async () => ({ data: [], error: null }),
    loadHealth: async () => ({
      data: [{ key: "cleaning", due: 20, done: 19, score: 95, prevScore: null }],
      error: null,
    }),
    loadShiftsToday: async () => ({
      data: {
        now: "2026-12-23T18:00:00Z",
        timeOn: false,
        shifts: [
          shift("s1", "a", "16:00", "21:00", "Commis chef"),
          shift("s2", "b", "18:30", "23:00", "Waiter"),
          shift("s3", "c", "07:00", "15:00", "Chef de partie"),
        ],
        entries: [],
        openBreaks: new Set(),
        onLeave: new Set(),
      },
      error: null,
    }),
  };
});
const shift = (id: string, who: string, from: string, to: string, role_label: string) => ({
  id,
  membership_id: who,
  location_id: "p1",
  starts_at: `2026-12-23T${from}:00Z`,
  ends_at: `2026-12-23T${to}:00Z`,
  role_label,
});
/** Every step the card knows, all done or all to do. */
const setupProgress = (done: boolean) =>
  Object.fromEntries(
    ["org", "locations", "team", "modules", ...MODULE_SETUP_STEPS.map((s) => s.module)].map((k) => [
      k,
      done,
    ]),
  );
vi.mock("@/core/time", async (orig) => ({
  ...(await orig<object>()),
  nowMs: () => Date.parse("2026-12-23T18:00:00Z"),
  londonToday: () => "2026-12-23",
}));

const { default: Page } = await import("../page");
const draw = async (stopAfterMs?: number) =>
  drawn(
    await Page({
      params: Promise.resolve({ orgSlug: "x" }),
      searchParams: Promise.resolve({}),
    } as never),
    stopAfterMs,
  );
const part = (html: string, from: string, to?: string) => {
  const start = html.indexOf(from);
  expect(start, from).toBeGreaterThan(-1);
  return html.slice(start, to ? html.indexOf(to, start) : undefined);
};
const text = (html: string) => html.replaceAll(/<[^>]+>/g, " ").replaceAll(/\s+/g, " ");
const item = (kind: string, n: number, over: object = {}) => ({
  kind,
  severity: 2,
  title: `${kind} ${n}`,
  detail: "Kitchen",
  due_at: null,
  link: `/go/${kind}/${n}`,
  ref_id: `${kind}-${n}`,
  location_id: null,
  owner_name: null,
  snoozed_until: null,
  escalated: false,
  ...over,
});
const five = [1, 2, 3, 4, 5].map((n) => item("task_overdue", n));
const mixed = [...five, item("leave_pending", 1), item("spa_clash", 1), item("event_task_mine", 1)];

beforeEach(() => {
  Object.assign(h, {
    items: async () => mixed,
    level: "management",
    off: [],
    pref: {},
    asked: [],
    setupDone: true,
    widgets: [],
    fail: [],
    briefings: { data: [], error: null },
  });
});

describe("the new Home", () => {
  it("shows the band, Needs you and Today in that order", async () => {
    const html = await draw();
    const at = ["data-home-band", 'id="home-needs"', 'id="home-today"'].map((s) => html.indexOf(s));
    expect(at[0]).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain("Good evening, Priya");
    expect(html).toContain("Wednesday 23 December");
    expect(text(part(html, 'data-figure="onShift"', 'data-figure="checks"'))).toContain("1 of 3");
    expect(text(part(html, 'data-figure="checks"', 'data-figure="covers"'))).toContain("0 of 1");
    expect(part(html, 'data-figure="health"')).toContain("95%");
  });

  it("each figure is a card that opens the page behind it", async () => {
    const html = await draw();
    const links = (key: string, next?: string) =>
      [
        ...part(html, `data-figure="${key}"`, next ? `data-figure="${next}"` : "</dl>").matchAll(
          /href="([^"]+)"/g,
        ),
      ].map((m) => m[1]);
    expect(links("onShift", "checks")).toEqual(["/app/x/rota?view=day"]);
    expect(links("checks", "covers")).toEqual(["/app/x/checklists"]);
    expect(links("covers", "health")).toEqual(["/app/x/rota/week-plan"]);
    expect(links("health")).toEqual(["/app/x/health"]);
  });

  it("with all properties, a figure opens the page that adds them up too", async () => {
    const { FIGURES } = await import("./band");
    const to = (all: boolean, whole: boolean) => FIGURES.map((f) => figureHref(f, all, whole));
    expect(to(true, true)).toEqual([
      "/reports#reports-figures",
      "/reports#reports-figures",
      "/reports#reports-figures",
      "/health",
    ]);
    // Reports leaves those figures out for someone limited to their departments.
    expect(to(true, false)).toEqual(FIGURES.map((f) => f.to));
    expect(to(false, true)).toEqual(FIGURES.map((f) => f.to));
  });

  it("shows three things at most in each box, its total, and all of them in My work", async () => {
    const html = await draw();
    const checks = part(html, 'data-needs="checks"', "</section>");
    expect(checks.match(/href="\/app\/x\/go\//g)).toHaveLength(3);
    expect(text(checks)).toContain("Checks 7");
    expect(checks).toContain("See all 7");
    expect(checks).toContain('href="/app/x/inbox?tab=checks"');
    const approve = part(html, 'data-needs="approve"', "</section>");
    expect(approve).toContain("Leave: leave_pending 1");
    expect(approve).toContain("Open in My work");
    expect(part(html, 'id="home-needs"')).toContain("8 things, most urgent first");
  });

  it("says Nothing waiting for an empty group", async () => {
    expect(part(await draw(), 'data-needs="team"', "</section>")).toContain("Nothing waiting");
  });

  it("adds up jobs by area to the Needs you total", async () => {
    const jobs = text(part(await draw(), 'data-today="jobs_by_area"', "</section>"));
    expect(jobs).toContain("Jobs by area 8");
    expect(jobs).toContain("Menu operations 5 to do");
    expect(jobs).toContain("Menu events 1 to do");
    expect(jobs).toContain("Menu rooms All clear");
  });

  it("lists what is still to come and who is here, in the picture's words", async () => {
    const html = await draw();
    const plan = text(part(html, 'data-today="today_plan"', "</section>"));
    expect(plan).toContain("18:30 Kofi starts");
    expect(plan).toContain("19:30 Private dining, 12 guests");
    expect(plan).toContain("22:00 Kitchen closing checks");
    // Late in the day the box fills up with the latest earlier ones, in time order.
    expect(plan).toContain("16:00 Rhys starts");
    const on = text(part(html, 'data-today="on_shift"', "</section>"));
    expect(on).toContain(
      "On shift 1 of 3 Rhys Lewis Commis chef 16:00–21:00 Finished today Anna Nowak",
    );
  });

  it("leaves out a figure whose module is off, and says when one failed or has no data", async () => {
    h.off = ["rota"];
    h.fail = ["checks"];
    const html = await draw();
    expect(html).not.toContain('data-figure="onShift"');
    expect(html).not.toContain('data-figure="covers"');
    expect(html).not.toContain('data-today="on_shift"');
    const checks = part(html, 'data-figure="checks"', 'data-figure="health"');
    expect(checks).toContain("Not available");
    expect(checks).toContain("Try again");
    h.off = [];
    expect(part(await draw(), 'data-figure="covers"', 'data-figure="health"')).toContain("No data");
  });

  it("never reads the old Overview's layout, and saves under its own place", async () => {
    h.pref = { dashboard: { order: ["health"], hidden: ["today_plan"] } };
    const html = await draw();
    expect(h.asked.sort()).toEqual(["page:home", "page:home"]);
    expect(html).toContain('data-surface="page:home"');
    expect(html).toContain('data-today="today_plan"');
    expect(html).not.toContain('data-home-card="health"');
  });

  it("shows a card the person added, under Today", async () => {
    h.pref = {
      "page:home": {
        order: ["today_plan", "on_shift", "jobs_by_area", "calendar"],
        hidden: ["on_shift"],
      },
    };
    const today = part(await draw(), 'id="home-today"');
    expect(today).toContain('data-home-card="calendar"');
    expect(today).toContain("<h2>Calendar</h2>");
    expect(today).not.toContain('data-today="on_shift"');
  });

  it("shows Getting started until the set-up is finished", async () => {
    h.widgets = ["getting_started"];
    h.setupDone = false;
    const words = messages.app.dashboard.setupTitle;
    const html = await draw();
    expect(html).toContain(words);
    expect(html.indexOf(words)).toBeLessThan(html.indexOf('id="home-needs"'));
    h.setupDone = true;
    expect(await draw()).not.toContain(words);
  });
});

describe("Home on a phone (owner's pictures, 27/12/2026)", () => {
  const card = (html: string, name: string) => part(html, `data-phone-card="${name}"`, "</li>");

  it("shows the person's areas as tiles, then Settings and All pages", async () => {
    const html = await draw();
    const tiles = [...html.matchAll(/data-tile="([^"]*)"/g)].map((m) => m[1]);
    expect(tiles).toEqual([...MENUS, "settings", "allpages"]);
    expect(html.indexOf('data-tile="allpages"')).toBeLessThan(html.indexOf('id="phone-today"'));
  });

  it("the cards say the same numbers as the computer's Home", async () => {
    const html = await draw();
    const needs = card(html, "needs");
    expect(text(needs)).toContain("Needs you 8 Checks 7 To approve 1 Team 0");
    expect(needs).toContain('href="/app/x/inbox"');
    const figures = card(html, "figures");
    expect(text(figures)).toContain("On shift 1 of 3 Checks done 0 of 1 Covers No data");
    expect(figures).toContain('href="/app/x/today"');
  });

  it("says so in words when nothing waits, and when a read failed, with another try", async () => {
    h.items = async () => [];
    expect(text(card(await draw(), "needs"))).toContain("Nothing is waiting for you");
    h.items = async () => null;
    h.fail = ["checks"];
    h.briefings = { data: null, error: "failed" };
    const html = await draw();
    expect(card(html, "needs")).not.toMatch(/>0</);
    expect(text(card(html, "figures"))).toContain("Checks done Not available");
    for (const name of ["needs", "figures", "briefing"])
      expect(card(html, name), name).toContain("Try again");
  });

  it("the briefing card: none yet, one, several, another property's, and no module", async () => {
    const at = (id: string, title: string, location_id: string | null) => ({
      id,
      title,
      location_id,
    });
    expect(text(card(await draw(), "briefing"))).toContain("No briefing for today yet.");
    h.briefings = { data: [at("1", "New menu", "p1"), at("2", "Elsewhere", "p2")], error: null };
    let html = card(await draw(), "briefing");
    expect(html).toContain("New menu");
    expect(html).not.toContain("Elsewhere");
    expect(html).toContain('href="/app/x/briefings/1"');
    h.briefings = { data: [at("1", "New menu", "p1"), at("3", "Pay day", null)], error: null };
    html = card(await draw(), "briefing");
    expect(text(html)).toContain("and 1 more");
    expect(html).toContain('href="/app/x/briefings"');
    h.off = ["briefings"];
    expect(await draw()).not.toContain('data-phone-card="briefing"');
  });
});

describe("help on Home", () => {
  it("has one help button in the band and one on a phone, on the plain colours and on a picture", async () => {
    for (const band of ["sunrise", "picture"]) {
      h.pref = { "page:home": { order: [], hidden: [], values: { band } } };
      const html = await draw();
      expect(html.match(/data-page-help-stub/g), band).toHaveLength(2);
      expect(part(html, `data-home-band="${band}"`, "<dl")).toContain('stub="by path"');
    }
  });
});

describe("the page behind Operational health", () => {
  const open = async () => {
    const { default: Health } = await import("../health/page");
    return drawn(await Health({ params: Promise.resolve({ orgSlug: "x" }) } as never));
  };

  it("shows the score and its areas, and that it is not a rating", async () => {
    const html = text(await open());
    expect(html).toContain("95%");
    expect(html).toContain("Food safety");
    expect(html).toContain("It is not an inspection rating");
  });

  it("is not there for somebody who sees none of the areas", async () => {
    h.off = ["food_safety", "rota", "maintenance"];
    await expect(open()).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});

describe("Home while the Action Centre is slow or down", () => {
  it("shows everything else, and never a number, 'nothing' or an error while it waits", async () => {
    h.items = () => new Promise(() => {});
    const html = await draw(500);
    expect(html).toContain("Good evening, Priya");
    expect(html).toContain('data-today="today_plan"');
    expect(html).toContain('data-today="on_shift"');
    expect(html).toContain("95%");
    const needs = part(html, 'id="home-needs"', 'id="home-today"');
    expect(needs).toContain("data-checking");
    expect(needs).toContain("To approve");
    expect(needs).not.toMatch(/Nothing|\d+ thing|couldn/);
    expect(html).not.toContain("All clear");
  });

  it("says so with Try again in both places when it fails, and keeps the band", async () => {
    h.items = async () => null;
    const html = await draw();
    expect(html).toContain("data-home-band");
    const failed = "Your work couldn&#x27;t be loaded just now.";
    // Said to screen readers and shown, on a computer and on a phone, and in Jobs by area.
    expect(html.split(failed)).toHaveLength(6);
    expect(part(html, 'data-today="jobs_by_area"', "</section>")).toContain("Try again");
    expect(part(html, 'id="home-needs"', 'id="home-today"')).toContain('<a href="/app/x"');
    expect(html).not.toMatch(/Nothing waiting|All clear/);
  });
});
