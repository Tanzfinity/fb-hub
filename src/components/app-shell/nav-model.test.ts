import { describe, expect, it } from "vitest";
import {
  activeGroup,
  flattenNav,
  isNavItemActive,
  NAV_GROUPS,
  navItemsFor,
  shapeNav,
  type NavGroupKey,
  type NavModel,
} from "./nav-model";
import { buildNavFixture, NAV_FIXTURES, type NavFixture as Fixture } from "./test-nav-model";

const base = "/app/x";
const groupLabels: Record<NavGroupKey, string> = {
  briefing: "groups.briefing",
  operations: "groups.operations",
  people: "groups.people",
  fnb: "groups.fnb",
  rooms: "groups.rooms",
  safety: "groups.safety",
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
      "/briefings",
      "/today",
      "/assistant",
      "/checklists",
      "/handovers",
      "/issues",
      "/actions",
      "/sops",
      "/rota",
      "/requests",
      "/clock",
      "/rota/timesheets",
      "/staff",
      "/allergens",
      "/stock",
      "/events",
      "/maintenance",
      "/food-safety",
      "/audits",
      "/tasks",
      "/approvals",
      "/reports",
      "/settings/locations",
      "/settings",
    ],
    added: ["/checklists", "/handovers", "/actions", "/requests"],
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
      "/briefings",
      "/assistant",
      "/checklists",
      "/actions",
      "/sops",
      "/rota",
      "/requests",
      "/clock",
      "/allergens",
      "/stock",
      "/tasks",
    ],
    added: ["/checklists", "/actions", "/requests"],
  },
  "(c) events on, no events permission": {
    fixture: NAV_FIXTURES["(c) events on, no events permission"],
    before: ["/", "/today", "/actions", "/rota", "/events"],
    after: ["/", "/today", "/actions", "/rota", "/requests", "/events"],
    added: ["/requests"],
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
      "/actions",
      "/clock",
      "/rota/timesheets",
      "/staff",
      "/approvals",
      "/settings",
    ],
    added: [],
  },
  "(e) one module only": {
    fixture: NAV_FIXTURES["(e) one module only"],
    before: ["/", "/today", "/checklists"],
    after: ["/", "/today", "/checklists", "/actions"],
    added: ["/actions"],
  },
  "(f) no optional modules (core only)": {
    fixture: NAV_FIXTURES["(f) no optional modules (core only)"],
    before: ["/", "/today", "/approvals", "/actions", "/settings/locations", "/settings"],
    after: ["/", "/today", "/actions", "/approvals", "/settings/locations", "/settings"],
    added: [],
  },
};

/**
 * The only pages allowed to be new: the split-out parts of the old combined items, and the
 * role-based workspace pages (09/12/2026): My requests and Departments.
 */
const SPLIT_OUT = ["/tasks", "/checklists", "/actions", "/handovers", "/requests", "/departments"];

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

  it("orders Overview, the groups, the singles, then the footer", () => {
    const model = everything();
    expect(labels(model.pinned)).toEqual(["overview"]);
    expect(NAV_GROUPS).toEqual(["briefing", "operations", "people", "fnb", "rooms", "safety"]);
    const keys = model.entries.map((e) => (e.kind === "group" ? e.key : e.item.href));
    // Rooms holds only Maintenance, so it is a plain link in its place.
    expect(keys).toEqual([
      "briefing",
      "operations",
      "people",
      "fnb",
      `${base}/maintenance`,
      "safety",
    ]);
    const groups = model.entries.flatMap((e) => (e.kind === "group" ? [e] : []));
    expect(groups.map((g) => labels(g.items))).toEqual([
      ["briefings", "today", "managerAssistant"],
      ["checklists", "handovers", "issues", "actions", "sops"],
      ["rota", "requests", "clock", "timesheets", "staff"],
      ["allergens", "stock", "events"],
      ["foodSafety", "audits"],
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "groups.briefing",
      "groups.operations",
      "groups.people",
      "groups.fnb",
      "groups.safety",
    ]);
    expect(labels(model.singles)).toEqual(["tasks", "approvals", "reports"]);
    expect(model.singles[1].badge).toBe(13);
    expect(labels(model.footer)).toEqual(["properties", "settings", "help"]);
  });

  it("renders a group with one page as a link (Rota and My requests make People a group)", () => {
    const model = build(FIXTURES["(c) events on, no events permission"].fixture);
    expect(model.entries.map((e) => (e.kind === "link" ? rel(e.item.href) : e.key))).toEqual([
      "/today",
      "/actions",
      "people",
      "/events",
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
    expect(model.entries.filter((e) => e.kind === "group")).toEqual([]);
    expect(model.entries.map((e) => e.kind === "link" && rel(e.item.href))).toEqual([
      "/today",
      "/actions",
    ]);
    const staff = build(FIXTURES["(b) frontline staff with a few modules"].fixture);
    expect(staff.entries.map((e) => (e.kind === "group" ? e.key : rel(e.item.href)))).toEqual([
      "briefing",
      "operations",
      "people",
      "fnb",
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
    expect(model.singles.find((i) => i.label === "approvals")?.badge).toBeUndefined();
  });

  it("marks Approvals for the streamed count when no count is given, and only then", () => {
    const live = build({ ...everythingFixture(), approvalsBadge: undefined });
    expect(live.singles.find((i) => i.label === "approvals")?.liveBadge).toBe("approvals");
    const fixed = build({ ...everythingFixture(), approvalsBadge: 3 });
    expect(fixed.singles.find((i) => i.label === "approvals")?.liveBadge).toBeUndefined();
  });

  it("shows Reports whenever the person has a report in the Reports hub", () => {
    const shift = { ...everythingFixture(), perms: ["time.manage"] };
    expect(labels(flattenNav(build({ ...shift, reports: true })))).toContain("reports");
    expect(labels(flattenNav(build({ ...everythingFixture(), reports: false })))).not.toContain(
      "reports",
    );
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
    expect(activeGroup(model, `${base}/today`)).toBe("briefing");
    expect(activeGroup(model, base)).toBeNull();
    expect(activeGroup(model, `${base}/reports`)).toBeNull();
    expect(activeGroup(model, `${base}/maintenance`)).toBeNull();
  });

  it("leaves Help out of the flat list unless asked", () => {
    const model = everything();
    expect(labels(flattenNav(model))).not.toContain("help");
    expect(labels(flattenNav(model, { includeExternal: true }))).toContain("help");
  });
});
