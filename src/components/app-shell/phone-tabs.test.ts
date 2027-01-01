import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { menuPagesFor } from "@/core/department-menu";
import type { PermissionKey } from "@/core/permissions";
import type { WorkspaceLevel } from "@/core/workspace-level";
import { buildMenus, MENU_ADDRESSES, menuPagesOf, type MenuGate } from "./menu-map";
import { AREA_SLUGS, flattenNav, narrowNav, navItemsFor, shapeNav } from "./nav-model";
import { activePhoneTab, phoneTabs, type PhoneTabLabels } from "./phone-tabs";
import { menuWord } from "./test-menus";
import { ALL_MODULES, buildNavFixture, GROUP_LABELS, NAV_FIXTURES } from "./test-nav-model";
import type { NavFixture } from "./test-nav-model";

const base = "/app/x";
const labels: PhoneTabLabels = {
  home: "Home",
  today: "Today",
  tasks: "Tasks",
  myWork: "My work",
  rota: "Rota",
  menu: "Menu",
  checklists: "Checklists",
  me: "Me",
  clock: "Clock",
};
const rel = (href: string) => (href === base ? "/" : href.slice(base.length));
const tabsFor = (f: NavFixture, level?: WorkspaceLevel) => {
  const model = buildNavFixture(f);
  const can = (p: PermissionKey) => f.perms.includes(p);
  const gate: MenuGate = { modules: new Set(f.modules), can, workforceReports: false };
  const menus = buildMenus({ base, model, gate, scope: null, t: menuWord });
  return phoneTabs(model, menus, base, labels, { level });
};
const tabsOf = (name: keyof typeof NAV_FIXTURES) => tabsFor(NAV_FIXTURES[name]);
const summary = (name: keyof typeof NAV_FIXTURES) =>
  tabsOf(name).map((t) => `${t.label} ${rel(t.href)}`);

describe("phone tabs", () => {
  it("a manager gets Home, My work, Rota, Menu", () => {
    expect(summary("(a) everything on, owner")).toEqual([
      "Home /",
      "My work /inbox",
      "Rota /rota/today",
      "Menu /more",
    ]);
  });

  it("without the Rota module: Home, My work, Menu", () => {
    for (const name of ["(d) time_attendance without rota", "(e) one module only"] as const)
      expect(summary(name)).toEqual(["Home /", "My work /inbox", "Menu /more"]);
  });

  it("My work carries the one red number", () => {
    expect(tabsOf("(a) everything on, owner")[1].liveBadge).toBe("work");
  });
});

describe("the lit phone tab", () => {
  const tabs = tabsOf("(a) everything on, owner");
  const lit = (path: string) => tabs[activePhoneTab(tabs, base + path)]?.label ?? null;

  it("lights the tab for its own pages", () => {
    expect(lit("")).toBe("Home");
    expect(lit("/inbox")).toBe("My work");
    for (const p of ["/rota/today", "/rota", "/rota/me", "/rota/leave", "/rota/shifts/3"])
      expect(lit(p), p).toBe("Rota");
    expect(lit("/more")).toBe("Menu");
  });

  it("Approvals, Action Centre and Today light the My work, My work and Home tabs", () => {
    expect(lit("/approvals")).toBe("My work");
    expect(lit("/actions/1")).toBe("My work");
    expect(lit("/notifications")).toBe("My work");
    expect(lit("/today")).toBe("Home");
  });

  it("lights nothing for pages that belong to none of them (owner, 01/01/2027)", () => {
    for (const p of ["/tasks/1", "/settings/locations", "/stock", "/search", "/rotating"])
      expect(lit(p), p).toBeNull();
  });

  it("lights nothing outside the workspace", () => {
    expect(activePhoneTab(tabs, "/account/security")).toBe(-1);
  });
});

describe("the staff tab set (workspace level staff)", () => {
  const staffTabs = (fixture: Parameters<typeof buildNavFixture>[0]) =>
    tabsFor(fixture, "staff").map((t) => `${t.label} ${rel(t.href)}`);

  it("Today, Rota (their shifts), Checklists and Me (owner's minimal staff layout, 18/12/2026)", () => {
    expect(
      staffTabs({
        modules: ["rota", "daily_operations", "tasks", "briefings"],
        perms: ["checklists.complete"],
        frontline: true,
        approver: false,
        seeSettings: false,
      }),
    ).toEqual(["Today /", "Rota /rota/me", "Checklists /checklists", "Me /me"]);
  });

  it("is chosen by the level: the same menu at management level gets the manager set", () => {
    const fixture = NAV_FIXTURES["(b) frontline staff with a few modules"];
    const mgmt = tabsFor(fixture, "management");
    expect(mgmt.map((t) => t.label)).not.toContain("Me");
  });

  it("a missing tab lets Tasks, then Clock, move up; Me is always last", () => {
    expect(
      staffTabs({
        modules: ["tasks", "briefings", "time_attendance"],
        perms: ["time.clock"],
        frontline: true,
        approver: false,
        seeSettings: false,
      }),
    ).toEqual(["Today /", "Tasks /tasks", "Clock /clock", "Me /me"]);
  });

  it("never offers Approvals to staff, and never more than four tabs", () => {
    const tabs = tabsFor(NAV_FIXTURES["(a) everything on, owner"], "staff");
    expect(tabs.length).toBeLessThanOrEqual(4);
    expect(tabs.map((t) => t.label)).not.toContain("Approvals");
  });

  it("lights Rota on every rota page, and Me only on the person's own pages", () => {
    const tabs = tabsFor(NAV_FIXTURES["(b) frontline staff with a few modules"], "staff");
    const at = (path: string) => tabs[activePhoneTab(tabs, base + path)]?.label ?? null;
    for (const p of ["/rota/me", "/rota/leave", "/rota/timesheets", "/requests/new", "/clock"])
      expect(at(p), p).toBe("Rota");
    expect(at("/me")).toBe("Me");
    expect(at("/me/letters/1")).toBe("Me");
    for (const p of ["/food-safety", "/allergens", "/more", "/inbox"]) expect(at(p), p).toBeNull();
  });

  it("a page with a button of its own lights that, not Rota", () => {
    const tabs = tabsFor(
      {
        modules: ["rota", "time_attendance"],
        perms: ["time.clock"],
        frontline: true,
        approver: false,
        seeSettings: false,
      },
      "staff",
    );
    expect(tabs.map((t) => t.label)).toEqual(["Today", "Rota", "Clock", "Me"]);
    expect(tabs[activePhoneTab(tabs, `${base}/clock`)].label).toBe("Clock");
  });
});

/**
 * Every address of the menu model, for the three kinds of person, each with every module and every
 * page the menus can offer them. `LIT` is written by hand on purpose: a new menu page lights nothing
 * unless it joins the Rota column, and then it must be added here.
 */
describe("the lit tab on every page of the menu model", () => {
  const OWN = "6f1c1d3e-8a3b-4c4f-9a43-2a3a3f0e1a11";
  const modules = new Set([
    ...ALL_MODULES,
    "hr_pay",
    "housekeeping",
    "spa",
    "pms",
    "regulatory_intelligence",
    "finance",
  ]);
  const STAFF_KEYS: PermissionKey[] = [
    "time.clock",
    "food_safety.record",
    "stock.count",
    "audits.conduct",
    "fnb.prep",
    "fnb.refusals_record",
    "housekeeping.clean",
    "spa.view",
    "finance.send_bill",
  ];
  const ROTA = [
    "/rota",
    "/rota/week-plan",
    "/rota/planning",
    "/rota/notice",
    "/rota/timesheets",
    "/rota/leave",
    "/rota/absence",
    "/rota/people",
    "/rota/takings",
    "/clock",
    "/requests",
    "/approvals/requests",
  ];
  const WORK = ["/inbox", "/approvals", "/actions", "/notifications"];
  const PEOPLE: Record<string, { level: WorkspaceLevel; lit: Record<string, string[]> }> = {
    owner: {
      level: "management",
      lit: { Home: ["", "/today"], "My work": WORK, Rota: ROTA, Menu: ["/more"] },
    },
    "department manager": {
      level: "department",
      lit: {
        Home: ["", "/today", `/departments/${OWN}`],
        "My work": WORK,
        Rota: ROTA,
        Menu: ["/more"],
      },
    },
    staff: {
      level: "staff",
      lit: {
        Today: ["", "/today"],
        Rota: ROTA.filter((p) => p.startsWith("/rota") || p === "/clock" || p === "/requests"),
        Checklists: ["/checklists"],
        Me: ["/me"],
      },
    },
  };

  for (const [name, { level, lit }] of Object.entries(PEOPLE)) {
    const staff = level === "staff";
    const can = (p: PermissionKey) => !staff || STAFF_KEYS.includes(p);
    let items = navItemsFor({
      base,
      modules,
      can,
      frontline: staff,
      approver: !staff,
      seeSettings: !staff,
      departments: true,
      reports: !staff,
      regulatory: !staff,
      t: (k) => k,
    });
    const scope =
      level === "department"
        ? menuPagesFor({ kinds: ["kitchen", "bar", "reception"], spa: true }, 2)
        : null;
    if (scope)
      items = narrowNav(items, { base, pages: scope, homeLabel: "Home", departmentIds: [OWN] });
    const model = shapeNav(items, GROUP_LABELS);
    const gate: MenuGate = { modules, can, workforceReports: !staff };
    const menus = buildMenus({ base, model, gate, scope, t: menuWord });
    const tabs = phoneTabs(model, menus, base, labels, { level });
    const at = (path: string) => tabs[activePhoneTab(tabs, base + path)]?.label ?? null;
    const expected = (path: string) =>
      Object.entries(lit).find(([, pages]) => pages.includes(path))?.[0] ?? null;

    it(`${name}: the button a page belongs to, or none`, () => {
      const pages = new Set([
        ...flattenNav(model).map((i) => i.href.slice(base.length)),
        ...menus.flatMap((m) =>
          menuPagesOf(m).flatMap((p) =>
            [p, ...(p.inside ?? [])].map((i) => i.href.slice(base.length)),
          ),
        ),
        ...MENU_ADDRESSES.filter((a) => a !== "/approvals/requests"),
        ...Object.values(AREA_SLUGS).map((s) => `/areas/${s}`),
        ...Object.values(lit).flat(),
        "/more",
        "/me",
        "/search",
        "/settings",
        "/settings/integrations",
        "/departments/another",
      ]);
      expect(pages.size).toBeGreaterThan(80);
      for (const path of pages) {
        expect(at(path), path || "home").toBe(expected(path));
        // A page under it belongs to the same button; the home is only itself.
        if (path && path !== "/approvals") expect(at(`${path}/123`), `${path}/123`).toBe(at(path));
      }
    });

    it(`${name}: every page under /rota lights Rota`, () => {
      const dir = join(process.cwd(), "src/app/app/[orgSlug]/rota");
      const routes = readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => /(^|\/)page\.tsx$/.test(f))
        .map((f) => `/rota/${f.replace(/\/?page\.tsx$/, "")}`.replace(/\/$/, ""));
      expect(routes.length).toBeGreaterThan(10);
      for (const r of routes) expect(at(r), r).toBe("Rota");
    });
  }
});
