import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

type Answer = { data: unknown; error: unknown; count?: number | null };
const db = vi.hoisted(() => ({
  answer: (() => ({ data: [], error: null, count: 0 })) as (what: string) => Answer,
  calls: [] as string[],
}));
const reads = vi.hoisted(() => ({ rota: vi.fn(), spa: vi.fn() }));
const parts = vi.hoisted(() => ({
  link: { ok: true, locationId: null } as
    { ok: true; locationId: string | null } | { ok: false } | "throws",
  rotaError: "failed",
  spaDay: null as object | null,
  property: "l1",
  rota: async (): Promise<unknown> => "ROTA PANEL",
  prefs: async (): Promise<unknown> => null,
}));

/** A query builder that takes any filter and answers with what the test set for the table. */
function query(what: string): unknown {
  db.calls.push(what);
  const q: unknown = new Proxy(
    {},
    {
      get: (_, key) =>
        key === "then"
          ? (ok: (a: Answer) => unknown, no: (e: unknown) => unknown) =>
              Promise.resolve()
                .then(() => db.answer(what))
                .then(ok, no)
          : () => q,
    },
  );
  return q;
}

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: parts.property }) }),
}));
vi.mock("./property-links", () => ({
  PropertyLinks: ({ locationId, children }: { locationId: string; children: ReactNode }) => (
    <div data-switch-to={locationId}>{children}</div>
  ),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: query, rpc: query }),
}));
vi.mock("next/navigation", async (load) => ({
  ...(await load<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/app/x",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/help/page-help", () => ({ PageHelp: () => null }));
vi.mock("next-intl", async (load) => ({
  ...(await load<typeof import("next-intl")>()),
  useTranslations: (namespace: "common") =>
    createTranslator({ locale: "en-GB", messages, namespace }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "common") =>
    createTranslator({ locale: "en-GB", messages, namespace }),
}));
vi.mock("@/core/workspace-prefs", async () => ({
  ...(await import("@/core/workspace-prefs-core")),
  getTemplate: async () => ({ doc: null, mandatoryKeys: [], source: null }),
  getPreference: () => parts.prefs(),
}));
vi.mock("@/modules/rota/components/today-rota-panel", () => ({
  TodayRotaPanel: () => parts.rota(),
  TodayRotaSkeleton: () => null,
}));
vi.mock("@/modules/spa/components/today-diary-panel", () => ({
  TodayDiaryPanel: async ({ locationId }: { locationId: string }) => `DIARY PANEL ${locationId}`,
  TodayDiarySkeleton: () => null,
}));
vi.mock("@/modules/rota/dept-day", async (load) => ({
  ...(await load<object>()),
  loadDeptRotaDay: async (_: unknown, ...args: unknown[]) => {
    reads.rota(...args);
    return { data: null, error: parts.rotaError };
  },
}));
vi.mock("@/modules/spa/dept-day", async (load) => ({
  ...(await load<object>()),
  loadSpaDay: async (_: unknown, ...args: unknown[]) => {
    reads.spa(...args);
    return parts.spaDay ? { data: parts.spaDay, error: null } : { data: null, error: "failed" };
  },
  spaLinkFor: async () => {
    if (parts.link === "throws") throw new Error("network");
    return parts.link;
  },
}));

import type { HomeDepartment } from "@/core/home";
import type { Workspace } from "@/core/tenancy";
import { cardsForKind } from "./cards";
import { DepartmentHome, preloadFirstPanel } from "./department-home";

const MODULES =
  "rota tasks briefings incidents housekeeping food_safety allergens stock events sop_library daily_operations maintenance pms handovers spa".split(
    " ",
  );
const PERMISSIONS =
  "rota.view rota.manage events.view stock.manage fnb.prep_manage fnb.refusals_view housekeeping.manage pms.view spa.manage spa.book food_safety.record tasks.manage incidents.manage".split(
    " ",
  );
const ws = (over: Partial<Record<keyof Workspace, unknown>> = {}) =>
  ({
    user: { id: "u1" },
    organisation: { id: "o1", slug: "x" },
    membershipId: "m1",
    role: { id: "r1", key: "k", name: "Role" },
    enabledModules: new Set(MODULES),
    permissions: new Set(PERMISSIONS),
    assignedLocationIds: new Set(["l1"]),
    departmentIds: new Set(["d1", "d2"]),
    departmentKinds: new Set(["foh"]),
    managedDepartmentIds: new Set(["d1", "d2"]),
    wholePropertyLocationIds: new Set(),
    jobPositions: [],
    locations: [{ id: "l1", name: "Harbour House" }],
    ...over,
  }) as unknown as Workspace;
const dept = (over: Partial<HomeDepartment> = {}): HomeDepartment => ({
  id: "d1",
  name: "Restaurant",
  kind: "foh",
  location_id: "l1",
  locationName: "Harbour House",
  ...over,
});

async function render(
  d = dept(),
  { departments = [d], atHome = true, as = ws() } = {},
): Promise<string> {
  const { prelude } = await prerender(
    await DepartmentHome({ ws: as, dept: d, departments, atHome }),
  );
  return (await new Response(prelude).text()).replaceAll("<!-- -->", "");
}

/** The number of times a card or panel says it could not load. */
const failures = (html: string) => html.split(messages.departmentHome.loadFailed).length - 1;

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  db.answer = () => ({ data: [], error: null, count: 0 });
  db.calls = [];
  reads.rota.mockClear();
  reads.spa.mockClear();
  parts.spaDay = null;
  parts.link = { ok: true, locationId: null };
  parts.rota = async () => "ROTA PANEL";
  parts.prefs = async () => null;
  parts.rotaError = "failed";
  parts.property = "l1";
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the first panel", () => {
  it("is the rota, or the diary of the spa the department runs", async () => {
    expect(await render()).toContain("ROTA PANEL");
    parts.link = { ok: true, locationId: "l9" };
    const spa = await render(dept({ kind: "other" }));
    expect(spa).toContain("DIARY PANEL l9");
    expect(spa).not.toContain("ROTA PANEL");
  });

  it.each([{ ok: false } as const, "throws" as const])(
    "says so when the spa link cannot be read, and never shows the rota instead (%s)",
    async (link) => {
      parts.link = link;
      const html = await render();
      expect(html).not.toContain("ROTA PANEL");
      expect(html).toContain("Try again: Today in this department");
    },
  );

  it("comes before the cards and needs attention", async () => {
    const html = await render();
    const at = (s: string) => html.indexOf(s);
    expect(at("ROTA PANEL")).toBeGreaterThan(at("</header>"));
    expect(at("data-card=")).toBeGreaterThan(at("data-first-panel"));
    expect(at("dept-needs")).toBeGreaterThan(html.lastIndexOf("data-card="));
    expect(at(messages.workspaceCustomise.open)).toBeGreaterThan(at("dept-needs"));
  });

  it("stands when the Action Centre and every card fail, and nothing asks the Action Centre", async () => {
    db.answer = () => ({ data: null, error: { code: "57014", message: "timeout" } });
    const html = await render();
    expect(html).toContain("ROTA PANEL");
    expect(html).toContain(messages.departmentHome.needs.loading);
    expect(db.calls).not.toContain("action_centre");
  });

  it("explains itself when the person may not see the rota", async () => {
    parts.rotaError = "hidden";
    parts.rota = async () => null;
    expect(await render()).toContain(
      "isn't switched on for you, so today".replaceAll("'", "&#x27;"),
    );
  });

  it("fails by itself, leaving the cards", async () => {
    parts.rota = async () => {
      throw new Error("boom");
    };
    const html = await render();
    expect(html).toContain("Try again: Today in this department");
    expect(html).toContain('data-card="covers"');
  });

  it("stands when the saved layout cannot be read", async () => {
    parts.prefs = async () => {
      throw new Error("network");
    };
    const html = await render();
    expect(html).toContain("ROTA PANEL");
    expect(html).toContain('data-card="covers"');
  });
});

describe("reading ahead", () => {
  const one = (over = {}) =>
    ws({
      workspaceLevel: "department",
      departmentIds: new Set(["d1"]),
      managedDepartmentIds: new Set(["d1"]),
      ...over,
    });

  it("starts the reads the panel will ask for, with one department", async () => {
    parts.link = { ok: true, locationId: "l1" };
    preloadFirstPanel(one());
    await vi.waitFor(() => expect(reads.spa).toHaveBeenCalled());
    const ahead = [reads.rota.mock.calls[0], reads.spa.mock.calls[0]];
    reads.rota.mockClear();
    reads.spa.mockClear();
    await render(dept(), { as: one() });
    expect([reads.rota.mock.calls[0], reads.spa.mock.calls[0]]).toEqual(ahead);
  });

  it("reads nothing ahead when the department has to be looked up", async () => {
    preloadFirstPanel(ws({ workspaceLevel: "department" }));
    preloadFirstPanel(one({ workspaceLevel: "management" }));
    await Promise.resolve();
    expect(reads.rota).not.toHaveBeenCalled();
    expect(reads.spa).not.toHaveBeenCalled();
  });
});

describe("events", () => {
  it("offers New event only to those who run events at the property", async () => {
    const as = ws({ permissions: new Set(["events.manage"]) });
    const events = dept({ kind: "events" });
    expect(await render(events, { as })).not.toContain("New event");
    db.answer = (what) => ({
      data:
        what === "my_department_kind_locations"
          ? [{ kind: "events", location_id: "l1", department_absent: false }]
          : [],
      error: null,
    });
    expect(await render(events, { as })).toContain("New event");
  });
});

describe("a department at another property", () => {
  const TWO = [
    { id: "l1", name: "Harbour House" },
    { id: "l2", name: "Mill Lane" },
  ];
  const at = (assigned: string[]) => ws({ locations: TWO, assignedLocationIds: new Set(assigned) });
  const wrapped = (html: string) => [...html.matchAll(/data-switch-to="(\w+)"/g)].map((m) => m[1]);
  const mill = dept({ location_id: "l2", locationName: "Mill Lane" });

  it("opens its links at its own property: buttons, first panel and cards", async () => {
    expect(wrapped(await render(mill, { as: at(["l1", "l2"]) }))).toEqual(["l2", "l2", "l2"]);
  });

  it("uses the spa's property for a business-wide spa", async () => {
    parts.link = { ok: true, locationId: "l2" };
    const html = await render(dept({ location_id: null }), { as: at(["l1", "l2"]) });
    expect(new Set(wrapped(html))).toEqual(new Set(["l2"]));
  });

  it("adds nothing with that property chosen, one property, or one that can't be chosen", async () => {
    expect(wrapped(await render())).toEqual([]);
    expect(wrapped(await render(mill, { as: at(["l1"]) }))).toEqual([]);
    parts.property = "l2";
    expect(wrapped(await render(mill, { as: at(["l1", "l2"]) }))).toEqual([]);
  });
});

describe("cards", () => {
  const KINDS = [
    "foh",
    "kitchen",
    "bar",
    "housekeeping",
    "reception",
    "maintenance",
    "events",
    "other",
  ];

  it.each(KINDS)("%s: every card that reads says so when its read fails", async (kind) => {
    db.answer = () => ({ data: null, error: { code: "57014", message: "timeout" } });
    const html = await render(dept({ kind }));
    // Whether the department has equipment of its
    // own could not be read either, so its food safety card is there to say so.
    const reading = new Set([...cardsForKind(kind), "food_safety"]);
    expect(failures(html)).toBe(reading.size);
  });

  it("counts a department's own equipment, and the kitchen's without it", async () => {
    const homes = [
      { equipment_id: "e1", department_id: "d1", department_kind: "bar", in_use: true },
    ];
    const answers: Record<string, unknown[]> = {
      fs_equipment_departments: homes,
      fs_equipment: [
        { id: "e1", name: "Bottle fridge" },
        { id: "e2", name: "Walk-in" },
      ],
      fs_temperature_logs: [{ id: "t1", equipment_id: "e1", in_range: false }],
    };
    db.answer = (what) => ({ data: answers[what] ?? [], error: null, count: 0 });
    const bar = await render(dept({ kind: "bar" }));
    expect(bar).toContain('data-card="food_safety"');
    expect(bar).toContain("Temperatures: 1 of 1 checked today.");
    expect(bar).toContain("1 reading out of range today.");
    expect(bar).not.toContain("Walk-in");
    expect(bar).not.toContain(messages.departmentHome.foodSafety.noCleaning);

    const kitchen = await render(dept({ id: "d2", kind: "kitchen" }));
    expect(kitchen).toContain("Temperatures: 0 of 1 checked today.");
    expect(kitchen).toContain("Not checked yet: Walk-in");
    expect(kitchen).toContain("1 piece of equipment counted in other departments.");
    expect(kitchen).not.toContain("out of range today");

    // Nothing of its own, or no department on it any more: no card, and the kitchen counts it.
    expect(await render(dept({ id: "d2", kind: "foh" }))).not.toContain('data-card="food_safety"');
    // Its only fridge taken out of use: no card either.
    answers.fs_equipment_departments = homes.map((h) => ({ ...h, in_use: false }));
    expect(await render(dept({ kind: "bar" }))).not.toContain('data-card="food_safety"');
    answers.fs_equipment_departments = [];
    expect(await render(dept({ kind: "bar" }))).not.toContain('data-card="food_safety"');
    const all = await render(dept({ id: "d2", kind: "kitchen" }));
    expect(all).toContain("Temperatures: 1 of 2 checked today.");
    expect(all).toContain("1 reading out of range today.");
  });

  it("a thrown read fails only its own card", async () => {
    db.answer = (what) => {
      if (what === "tasks") throw new Error("network");
      return { data: [], error: null, count: 0 };
    };
    const html = await render();
    expect(failures(html)).toBe(1);
    expect(html).toContain("Try again: Open tasks");
  });

  it("a spa's cards say so when the day cannot be read", async () => {
    parts.link = { ok: true, locationId: "l1" };
    db.answer = () => ({ data: null, error: { code: "57014", message: "timeout" } });
    const html = await render(dept({ kind: "other" }));
    const reading = cardsForKind("other", true);
    expect(failures(html)).toBe(reading.length + 1); // and food safety, as above
  });

  it("a thermal session needs no therapist, and arrivals say whether they are confirmed", async () => {
    parts.link = { ok: true, locationId: "l1" };
    // Noon, so "in half an hour" is still the same day whenever the tests run.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00Z") });
    const start = new Date(Date.now() + 30 * 60_000).toISOString();
    const end = new Date(Date.now() + 90 * 60_000).toISOString();
    const booking = (id: string, over: object) => ({
      id,
      bookingId: id,
      booking_id: id,
      starts_at: start,
      ends_at: end,
      status: "booked",
      confirmed: false,
      clash: false,
      guest_name: `Guest ${id}`,
      therapist_id: null,
      room_id: "r1",
      unmapped_code: null,
      ...over,
    });
    parts.spaDay = {
      day: "2026-12-22",
      appointments: [
        booking("Thermal", { needsTherapist: false, confirmed: true }),
        booking("Massage", { needsTherapist: true }),
      ],
      therapists: [],
      shifts: [],
      leave: [],
      blocks: [],
      openHours: null,
      closed: false,
    };
    const html = await render(dept({ kind: "other" }));
    // Cards stream in separately, so each is found by its title.
    const card = (title: string) =>
      html.split(/<h[23][ >]/).find((part) => part.includes(`>${title}<`))!;
    const sort = card(messages.departmentHome.cards.spa_clashes);
    expect(sort).toContain("Guest Massage");
    expect(sort).not.toContain("Guest Thermal");
    const next = card(messages.departmentHome.cards.spa_arrivals);
    expect(next).toMatch(/Guest Thermal[\s\S]*data-tone="confirmed"[^>]*>Confirmed</);
    expect(next).toMatch(/Guest Massage[\s\S]*data-tone="booked"[^>]*>Booked</);
  });

  it("an empty card is its name and one line: no count, no picture", async () => {
    const html = await render(dept({ kind: "bar" }));
    const issues = html
      .split(/<h2[ >]/)
      .find((part) => part.includes(`>${messages.departmentHome.cards.issues}<`))!;
    expect(issues).toContain(messages.departmentHome.issues.empty);
    expect(issues.split("</section>")[0]).not.toContain("<svg");
    expect(html).not.toContain("Manage this department");
  });

  it("empty is said honestly", async () => {
    const kitchen = await render(dept({ kind: "kitchen" }));
    expect(kitchen).toContain("No prep list built today");
    expect(failures(kitchen)).toBe(0);
    expect(await render()).toContain("No forecast entered");
    expect(await render(dept({ kind: "reception" }))).toContain("Hotel system not connected");
  });

  it("cards the person may not have are not read or shown", async () => {
    const html = await render(dept(), {
      as: ws({ enabledModules: new Set(["rota", "tasks"]), permissions: new Set(["rota.view"]) }),
    });
    expect([...html.matchAll(/data-card="(\w+)"/g)].map((m) => m[1])).toEqual(["covers", "tasks"]);
    expect(db.calls).not.toContain("ev_events");
    expect(html).toContain("Your tasks");
    expect(html).not.toContain("Edit rota");
  });
});

describe("the switcher", () => {
  const bar = dept({ id: "d2", name: "Bar", kind: "bar" });

  it("only shows with two or more departments", async () => {
    expect(await render()).not.toContain(messages.departmentHome.switcher.label);
  });

  it("switches in place at home, and between pages elsewhere", async () => {
    const departments = [dept(), bar];
    const home = await render(dept(), { departments });
    expect(home).toContain('href="/app/x?dept=d2"');
    const page = await render(dept(), { departments, atHome: false });
    expect(page).toContain('href="/app/x/departments/d2"');
  });

  it("names the property when two departments share a name", async () => {
    const twin = dept({ id: "d2", location_id: "l2", locationName: "Mill Lane" });
    const html = await render(dept(), { departments: [dept(), twin] });
    expect(html).toContain("Restaurant, Mill Lane");
  });
});
