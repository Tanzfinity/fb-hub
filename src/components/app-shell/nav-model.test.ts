import { describe, expect, it } from "vitest";
import {
  activeGroup,
  areaLink,
  areaBySlug,
  areaTabs,
  flattenNav,
  isNavItemActive,
  NAV_GROUPS,
  navItemsFor,
  shapeNav,
  withServicePages,
  type NavGroupKey,
  type NavModel,
} from "./nav-model";
import { buildNavFixture, NAV_FIXTURES, type NavFixture as Fixture } from "./test-nav-model";

const base = "/app/x";
const groupLabels: Record<NavGroupKey, string> = {
  briefing: "groups.briefing",
  operations: "groups.operations",
  guests: "groups.guests",
  fnb: "groups.fnb",
  events: "groups.events",
  rooms: "groups.rooms",
  spa: "groups.spa",
  people: "groups.people",
  finance: "groups.finance",
  safety: "groups.safety",
  maintenance: "groups.maintenance",
  marketing: "groups.marketing",
  intelligence: "groups.intelligence",
};

/**
 * The six module and permission mixes. `before` is what the menu offered before the
 * regrouping (copied from the old `navItemsFor`, in its order); `after` is the new
 * order. Paths are relative to the workspace.
 */
const FIXTURES: Record<
  string,
  { fixture: Fixture; before: string[]; after: string[]; added: string[] }
> = {
  "(a) everything on, owner": {
    fixture: NAV_FIXTURES["(a) everything on, owner"],
    before: [
      "/",
      "/today",
      "/approvals",
      "/tasks",
      "/briefings",
      "/issues",
      "/food-safety",
      "/allergens",
      "/audits",
      "/rota",
      "/clock",
      "/rota/timesheets",
      "/staff",
      "/maintenance",
      "/stock",
      "/events",
      "/sops",
      "/assistant",
      "/reports",
      "/settings/locations",
      "/settings",
    ],
    after: [
      "/",
      "/today",
      "/inbox",
      "/briefings",
      "/assistant",
      "/checklists",
      "/handovers",
      "/tasks",
      "/issues",
      "/actions",
      "/approvals",
      "/sops",
      "/restaurant",
      "/kitchen",
      "/bar",
      "/allergens",
      "/stock",
      "/stock/suppliers",
      "/events",
      "/rota",
      "/requests",
      "/clock",
      "/rota/timesheets",
      "/staff",
      "/food-safety",
      "/audits",
      "/maintenance",
      "/reports",
      "/settings/locations",
      "/settings",
    ],
    added: [
      "/inbox",
      "/checklists",
      "/handovers",
      "/actions",
      "/requests",
      "/restaurant",
      "/kitchen",
      "/bar",
      "/stock/suppliers",
    ],
  },
  "(b) frontline staff with a few modules": {
    fixture: NAV_FIXTURES["(b) frontline staff with a few modules"],
    before: [
      "/",
      "/tasks",
      "/briefings",
      "/allergens",
      "/rota",
      "/clock",
      "/stock",
      "/sops",
      "/assistant",
    ],
    after: [
      "/",
      "/inbox",
      "/briefings",
      "/assistant",
      "/checklists",
      "/tasks",
      "/actions",
      "/sops",
      "/restaurant",
      "/kitchen",
      "/bar",
      "/allergens",
      "/stock",
      "/rota",
      "/requests",
      "/clock",
    ],
    added: ["/inbox", "/checklists", "/actions", "/requests", "/restaurant", "/kitchen", "/bar"],
  },
  "(c) events on, no events permission": {
    fixture: NAV_FIXTURES["(c) events on, no events permission"],
    before: ["/", "/today", "/actions", "/rota", "/events"],
    after: ["/", "/today", "/inbox", "/actions", "/restaurant", "/events", "/rota", "/requests"],
    added: ["/inbox", "/requests", "/restaurant"],
  },
  "(d) time_attendance without rota": {
    fixture: NAV_FIXTURES["(d) time_attendance without rota"],
    before: [
      "/",
      "/today",
      "/approvals",
      "/actions",
      "/clock",
      "/rota/timesheets",
      "/staff",
      "/settings",
    ],
    after: [
      "/",
      "/today",
      "/inbox",
      "/actions",
      "/approvals",
      "/clock",
      "/rota/timesheets",
      "/staff",
      "/settings",
    ],
    added: ["/inbox"],
  },
  "(e) one module only": {
    fixture: NAV_FIXTURES["(e) one module only"],
    before: ["/", "/today", "/checklists"],
    after: ["/", "/today", "/inbox", "/checklists", "/actions", "/restaurant", "/bar"],
    added: ["/inbox", "/actions", "/restaurant", "/bar"],
  },
  "(f) no optional modules (core only)": {
    fixture: NAV_FIXTURES["(f) no optional modules (core only)"],
    before: ["/", "/today", "/approvals", "/actions", "/settings/locations", "/settings"],
    after: ["/", "/today", "/inbox", "/actions", "/approvals", "/settings/locations", "/settings"],
    added: ["/inbox"],
  },
};

/**
 * The only pages allowed to be new: the split-out parts of the old combined items, and the
 * role-based workspace pages (09/12/2026): My requests and Departments, and the Food & Beverage
 * pages and existing pages listed under their domains (11/12/2026).
 */
const SPLIT_OUT = [
  // My work, everyone's one inbox (Phase A4, 17/12/2026).
  "/inbox",
  "/tasks",
  "/checklists",
  "/actions",
  "/handovers",
  "/requests",
  "/departments",
  // Food & Beverage pages and existing pages given their own menu entry (11/12/2026).
  "/restaurant",
  "/kitchen",
  "/bar",
  "/stock/suppliers",
  "/food-safety/suppliers",
  "/food-safety/haccp",
  "/rota/planning",
  "/staff/pay",
];

const rel = (href: string) => (href === base ? "/" : href.slice(base.length));
const hrefsOf = (model: NavModel) => flattenNav(model).map((i) => rel(i.href));
const labels = (items: { label: string }[]) => items.map((i) => i.label);
const build = (f: Fixture): NavModel => buildNavFixture(f, groupLabels);
const everythingFixture = (): Fixture => FIXTURES["(a) everything on, owner"].fixture;
const everything = () => build(everythingFixture());

describe("navigation model", () => {
  describe.each(Object.entries(FIXTURES))("%s", (_name, { fixture, before, after, added }) => {
    it("every page reachable today is still in flattenNav", () => {
      const now = hrefsOf(build(fixture));
      expect(now).toEqual(after);
      for (const href of before) expect(now).toContain(href);
      const extra = now.filter((h) => !before.includes(h));
      expect(extra.sort()).toEqual([...added].sort());
      for (const href of extra) expect(SPLIT_OUT).toContain(href);
    });

    it("Action Centre is present", () => {
      expect(hrefsOf(build(fixture))).toContain("/actions");
    });

    it("lights exactly one menu item for each page in it", () => {
      const flat = flattenNav(build(fixture), { includeExternal: true });
      for (const item of flat) {
        const active = flat.filter((i) => isNavItemActive(i, item.href)).map((i) => i.href);
        expect(active, item.href).toEqual([item.href]);
      }
    });

    it("lights the right item on sub-routes", () => {
      const flat = flattenNav(build(fixture), { includeExternal: true });
      const present = new Set(flat.map((i) => i.href));
      const cases: [string, string][] = [
        ["/rota/timesheets", "/rota/timesheets"],
        ["/rota/clocking", "/rota/timesheets"],
        ["/rota/clocking/poster", "/rota/timesheets"],
        ["/rota/leave", "/rota"],
        ["/rota/shifts/1", "/rota"],
        ["/tasks/1", "/tasks"],
        ["/checklists/templates/new", "/checklists"],
        ["/checklists/runs/1", "/checklists"],
        ["/issues/new", "/issues"],
        ["/handovers/1", "/handovers"],
        ["/briefings/new", "/briefings"],
        ["/food-safety/temperatures", "/food-safety"],
        ["/settings/locations", "/settings/locations"],
        ["/settings/roles/1", "/settings"],
      ];
      for (const [path, owner] of cases) {
        const active = flat.filter((i) => isNavItemActive(i, base + path)).map((i) => i.href);
        expect(active, path).toEqual(present.has(base + owner) ? [base + owner] : []);
      }
    });
  });

  it("puts Today beside Overview as a home tab, not in a menu area (Phase A1, 17/12/2026)", () => {
    const model = everything();
    expect(labels(model.pinned)).toEqual(["overview", "today", "myWork"]);
    for (const e of model.entries)
      if (e.kind === "group") expect(labels(e.items)).not.toContain("today");
  });

  it("orders Overview, the domains, then the footer", () => {
    const model = everything();
    expect(labels(model.pinned)).toEqual(["overview", "today", "myWork"]);
    expect(NAV_GROUPS).toEqual([
      "briefing",
      "operations",
      "guests",
      "fnb",
      "events",
      "rooms",
      "spa",
      "people",
      "finance",
      "safety",
      "maintenance",
      "marketing",
      "intelligence",
    ]);
    const keys = model.entries.map((e) => (e.kind === "link" ? e.item.href : e.key));
    // Maintenance and Reports are one page each: plain links under their domain's name.
    expect(keys).toEqual([
      "briefing",
      "operations",
      "fnb",
      `${base}/events`,
      "people",
      "safety",
      `${base}/maintenance`,
      `${base}/reports`,
    ]);
    const groups = model.entries.flatMap((e) => (e.kind === "group" ? [e] : []));
    expect(groups.map((g) => labels(g.items))).toEqual([
      ["briefings", "managerAssistant"],
      ["checklists", "handovers", "tasks", "issues", "actions", "approvals", "sops"],
      ["restaurant", "kitchen", "bar", "allergens", "stock", "suppliers"],
      ["rota", "requests", "clock", "timesheets", "staff"],
      ["foodSafety", "audits"],
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "groups.briefing",
      "groups.operations",
      "groups.fnb",
      "groups.people",
      "groups.safety",
    ]);
    // The menu names one-page areas as the area; Intelligence's page keeps its own name beside
    // the area's dashboard (owner, 11/12/2026).
    const links = model.entries.flatMap((e) => (e.kind === "link" ? [e] : []));
    expect(links.map((l) => [areaLink(l).label, areaLink(l).icon])).toEqual([
      ["events", "events"],
      ["groups.maintenance", "maintenance"],
      ["groups.intelligence", "intelligence"],
    ]);
    expect(links.map((l) => l.item.label)).toEqual(["events", "groups.maintenance", "reports"]);
    expect(model.singles).toEqual([]);
    const approvals = flattenNav(model).find((i) => i.label === "approvals");
    expect(approvals?.badge).toBe(13);
    expect(labels(model.footer)).toEqual(["properties", "settings", "help"]);
  });

  it("lists domains with no module yet as Soon, only when asked (people who manage)", () => {
    const items = navItemsFor({
      base,
      modules: new Set(),
      can: () => false,
      frontline: false,
      approver: false,
      seeSettings: true,
      t: (k) => k,
    });
    const soon = (m: NavModel) =>
      m.entries.filter((e) => e.kind === "soon").map((e) => [e.key, e.label]);
    expect(soon(shapeNav(items, groupLabels))).toEqual([]);
    expect(soon(shapeNav(items, groupLabels, { soon: true }))).toEqual([
      ["guests", "groups.guests"],
      ["spa", "groups.spa"],
      ["marketing", "groups.marketing"],
    ]);
    // Soon entries are not pages: never in the flat list (jump box, More, phone tabs).
    expect(
      flattenNav(shapeNav(items, groupLabels, { soon: true })).map((i) => rel(i.href)),
    ).toEqual(["/", "/today", "/inbox", "/actions", "/settings"]);
  });

  it("gives HACCP, suppliers, labour and pay their own entries without lighting two items", () => {
    const perms = new Set(["food_safety.record", "stock.manage", "rota.manage", "pay.manage"]);
    const model = shapeNav(
      navItemsFor({
        base,
        modules: new Set(["food_safety", "stock", "rota", "staff", "hr_pay"]),
        can: (p) => perms.has(p),
        frontline: false,
        approver: false,
        seeSettings: true,
        t: (k) => k,
      }),
      groupLabels,
    );
    const flat = flattenNav(model);
    const hrefs = flat.map((i) => rel(i.href));
    expect(hrefs).toEqual(
      expect.arrayContaining([
        "/food-safety/haccp",
        "/food-safety/suppliers",
        "/stock/suppliers",
        "/rota/planning",
        "/staff/pay",
      ]),
    );
    const finance = model.entries.find((e) => e.key === "finance");
    expect(finance?.kind === "group" && labels(finance.items)).toEqual(["labour", "pay"]);
    for (const path of [
      "/food-safety/haccp",
      "/food-safety/suppliers/abc",
      "/stock/suppliers/abc",
      "/rota/planning",
      "/staff/pay",
      "/food-safety/equipment",
      "/rota",
    ]) {
      const lit = flat.filter((i) => isNavItemActive(i, base + path));
      expect(lit.length, path).toBe(1);
    }
  });

  it("gives a staff phone one Food & Beverage row with every service page, one lit at a time", () => {
    const model = shapeNav(
      navItemsFor({
        base,
        modules: new Set(["daily_operations", "allergens"]),
        can: () => false,
        frontline: true,
        approver: false,
        seeSettings: false,
        t: (k) => k,
      }),
      groupLabels,
    );
    const page = (path: string) => ({ href: base + path, label: path, icon: "fnb" });
    const service = ["/restaurant", "/kitchen", "/bar", "/kitchen/prep", "/eighty-six"].map(page);
    const more = withServicePages(model, service);
    const before = areaTabs(model, `${base}/kitchen`)!.tabs.map((i) => i.href);
    const row = areaTabs(more, `${base}/kitchen`)!.tabs;
    expect(row.map((i) => i.href)).toEqual(expect.arrayContaining(before));
    for (const p of service) expect(row.map((i) => i.href)).toContain(p.href);
    for (const p of service) {
      const lit = areaTabs(more, p.href)!.tabs.filter((i) => isNavItemActive(i, p.href));
      expect(lit.map((i) => i.href)).toEqual([p.href]);
    }
    // Beside the other service pages, not after Recipes & allergens at the end of the row.
    const at = (path: string) => row.findIndex((i) => i.href === base + path);
    expect(at("/kitchen/prep")).toBe(at("/bar") + 1);
    expect(at("/eighty-six")).toBeLessThan(at("/allergens"));
    expect(withServicePages(model, [])).toEqual(model);
  });

  it("puts Finance first in its area, only with the module and finance.view", () => {
    const finance = (modules: string[], perms: string[]) => {
      const model = shapeNav(
        navItemsFor({
          base,
          modules: new Set(modules),
          can: (p) => perms.includes(p),
          frontline: false,
          approver: false,
          seeSettings: true,
          t: (k) => k,
        }),
        groupLabels,
      );
      return flattenNav(model).map((i) => rel(i.href));
    };
    expect(finance(["finance"], ["finance.view"])).toContain("/finance");
    expect(finance(["finance"], ["finance.manage", "finance.bills"])).not.toContain("/finance");
    expect(finance([], ["finance.view"])).not.toContain("/finance");
  });

  it("renders an area with one page as a link (Events is its own area, 17/12/2026)", () => {
    const model = build(FIXTURES["(c) events on, no events permission"].fixture);
    expect(model.entries.map((e) => (e.kind === "link" ? rel(e.item.href) : e.key))).toEqual([
      "/actions",
      "/restaurant",
      "/events",
      "people",
    ]);
  });

  it("adds Departments to Operations only for people with a department page", () => {
    const fixture = FIXTURES["(e) one module only"].fixture;
    expect(hrefsOf(build(fixture))).not.toContain("/departments");
    const withDepts = shapeNav(
      navItemsFor({
        base,
        modules: new Set(fixture.modules),
        can: () => false,
        frontline: true,
        approver: false,
        seeSettings: false,
        departments: true,
        t: (k) => k,
      }),
      groupLabels,
    );
    const ops = withDepts.entries.find((e) => e.key === "operations");
    expect(ops?.kind === "group" && ops.items.map((i) => rel(i.href))).toEqual([
      "/checklists",
      "/actions",
      "/departments",
    ]);
  });

  it("hides empty groups", () => {
    const model = build(FIXTURES["(f) no optional modules (core only)"].fixture);
    expect(model.entries.map((e) => (e.kind === "link" ? rel(e.item.href) : e.key))).toEqual([
      "operations",
    ]);
    const staff = build(FIXTURES["(b) frontline staff with a few modules"].fixture);
    expect(staff.entries.map((e) => (e.kind === "link" ? rel(e.item.href) : e.key))).toEqual([
      "briefing",
      "operations",
      "fnb",
      "people",
    ]);
  });

  it("leaves out Today for frontline staff and Approvals for non-approvers", () => {
    const flat = labels(
      flattenNav(build({ ...everythingFixture(), frontline: true, approver: false })),
    );
    expect(flat).not.toContain("today");
    expect(flat).not.toContain("approvals");
  });

  it("gives no badge for zero approvals", () => {
    const model = build({ ...everythingFixture(), approvalsBadge: 0 });
    expect(flattenNav(model).find((i) => i.label === "approvals")?.badge).toBeUndefined();
  });

  it("gives My work the one live count and Approvals none of its own (Phase A4)", () => {
    const live = build({ ...everythingFixture(), approvalsBadge: undefined });
    const flat = flattenNav(live);
    expect(flat.find((i) => i.label === "approvals")?.liveBadge).toBeUndefined();
    const myWork = flat.find((i) => i.label === "myWork");
    expect(myWork?.href).toBe("/app/x/inbox");
    expect(myWork?.liveBadge).toBe("work");
    expect(live.pinned.map((i) => i.label)).toContain("myWork");
  });

  it("gives everyone My work, frontline staff included", () => {
    const staff = build({ ...everythingFixture(), frontline: true, approver: false });
    expect(staff.pinned.map((i) => i.label)).toContain("myWork");
  });

  it("shows Reports whenever the person has a report in the Reports hub", () => {
    const shift = { ...everythingFixture(), perms: ["time.manage"] };
    expect(hrefsOf(build({ ...shift, reports: true }))).toContain("/reports");
    expect(hrefsOf(build({ ...everythingFixture(), reports: false }))).not.toContain("/reports");
  });

  it("keeps the permission conditions on modules", () => {
    const flat = labels(flattenNav(build({ ...everythingFixture(), perms: ["time.clock"] })));
    expect(flat).not.toContain("audits");
    expect(flat).not.toContain("stock");
    expect(flat).not.toContain("reports");
    expect(flat).not.toContain("managerAssistant");
    expect(flat).toContain("clock");
    expect(flat).not.toContain("timesheets");
    expect(flat).not.toContain("properties");
    expect(flat).toContain("events");
  });

  it("keeps exclude and match rules and marks Help as external", () => {
    const model = everything();
    const flat = flattenNav(model, { includeExternal: true });
    const rota = flat.find((i) => i.label === "rota");
    expect(rota?.exclude).toEqual([`${base}/rota/timesheets`, `${base}/rota/clocking`]);
    const timesheets = flat.find((i) => i.label === "timesheets");
    expect(timesheets?.match).toEqual([`${base}/rota/clocking`]);
    const settings = flat.find((i) => i.label === "settings");
    expect(settings?.exclude).toEqual([`${base}/settings/locations`]);
    const help = model.footer.find((i) => i.label === "help");
    expect(help?.href).toBe("/help");
    expect(help && "external" in help && help.external).toBe(true);
  });

  it("finds the group holding the current page", () => {
    const model = everything();
    expect(activeGroup(model, `${base}/rota/timesheets`)).toBe("people");
    expect(activeGroup(model, `${base}/rota`)).toBe("people");
    expect(activeGroup(model, `${base}/food-safety/temperatures`)).toBe("safety");
    expect(activeGroup(model, `${base}/allergens`)).toBe("fnb");
    expect(activeGroup(model, `${base}/checklists/history`)).toBe("operations");
    // Today is a home tab beside Overview (17/12/2026), in no area.
    expect(activeGroup(model, `${base}/today`)).toBeNull();
    expect(activeGroup(model, `${base}/briefings`)).toBe("briefing");
    expect(activeGroup(model, base)).toBeNull();
    // Intelligence has its own dashboard, so Reports sits inside an area (owner, 11/12/2026).
    expect(activeGroup(model, `${base}/reports`)).toBe("intelligence");
    expect(activeGroup(model, `${base}/areas/intelligence`)).toBe("intelligence");
    expect(activeGroup(model, `${base}/areas/food-beverage`)).toBe("fnb");
    // A single-section area has no dashboard and no tabs.
    expect(activeGroup(model, `${base}/maintenance`)).toBeNull();
  });

  it("leaves Help out of the flat list unless asked", () => {
    const model = everything();
    expect(labels(flattenNav(model))).not.toContain("help");
    expect(labels(flattenNav(model, { includeExternal: true }))).toContain("help");
  });

  describe("area homes (owner, 11/12/2026)", () => {
    const home = (model: NavModel, key: NavGroupKey) => {
      const e = model.entries.find((x) => x.key === key);
      return e && e.kind !== "soon" ? rel(e.home.href) : undefined;
    };

    it("opens an area with several sections on its own dashboard", () => {
      const model = everything();
      expect(home(model, "operations")).toBe("/areas/operations");
      expect(home(model, "fnb")).toBe("/areas/food-beverage");
      expect(home(model, "people")).toBe("/areas/people");
      expect(home(model, "safety")).toBe("/areas/safety");
    });

    it("opens Daily Briefing and Intelligence on their own dashboards", () => {
      const model = everything();
      expect(home(model, "briefing")).toBe("/areas/briefing");
      expect(home(model, "intelligence")).toBe("/areas/intelligence");
    });

    it("opens an area with one section straight on that page", () => {
      const model = everything();
      expect(home(model, "maintenance")).toBe("/maintenance");
    });

    it("finds an area by its address only when the person has its dashboard", () => {
      const model = everything();
      expect(areaBySlug(model, "food-beverage")?.key).toBe("fnb");
      expect(areaBySlug(model, "intelligence")?.key).toBe("intelligence");
      expect(areaBySlug(model, "maintenance")).toBeUndefined();
      expect(areaBySlug(model, "briefing")?.key).toBe("briefing");
      expect(areaBySlug(model, "nope")).toBeUndefined();
    });

    it("gives the area's tabs for any page inside it, dashboard first", () => {
      const model = everything();
      const fnb = areaTabs(model, `${base}/kitchen`);
      expect(fnb?.key).toBe("fnb");
      expect(fnb?.tabs.map((t) => rel(t.href))[0]).toBe("/areas/food-beverage");
      expect(fnb?.tabs.map((t) => rel(t.href))).toContain("/kitchen");
      expect(areaTabs(model, `${base}/areas/food-beverage`)?.key).toBe("fnb");
      // Deep pages light up their area.
      expect(areaTabs(model, `${base}/food-safety/haccp`)?.key).toBe("safety");
      expect(areaTabs(model, `${base}/rota/timesheets`)?.key).toBe("people");
      // Daily Briefing has its own dashboard, first among its tabs (owner, 12/12/2026).
      expect(areaTabs(model, `${base}/briefings`)?.tabs.map((t) => rel(t.href))[0]).toBe(
        "/areas/briefing",
      );
      // No tabs on the main Overview, single-section areas or the foot.
      expect(areaTabs(model, base)).toBeNull();
      expect(areaTabs(model, `${base}/maintenance`)).toBeNull();
      expect(areaTabs(model, `${base}/settings`)).toBeNull();
    });
  });
});
