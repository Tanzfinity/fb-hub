import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { menuPagesFor } from "@/core/department-menu";
import type { PermissionKey } from "@/core/permissions";
import messages from "@/messages/en-GB.json";
import {
  buildMenus,
  menuFor,
  menuJumpPages,
  menuPagesOf,
  MENU_ADDRESSES,
  openMenuKey,
  settingsLinks,
  type MenuGate,
} from "./menu-map";
import { AREA_SLUGS, flattenNav, narrowNav, navItemsFor, shapeNav } from "./nav-model";
import { GROUP_LABELS } from "./test-nav-model";

const base = "/app/x";
const EVERY_MODULE = [
  "tasks",
  "daily_operations",
  "briefings",
  "incidents",
  "handovers",
  "food_safety",
  "allergens",
  "audits",
  "rota",
  "time_attendance",
  "staff",
  "hr_pay",
  "maintenance",
  "stock",
  "events",
  "sop_library",
  "assistant",
  "reporting",
  "housekeeping",
  "spa",
  "pms",
  "regulatory_intelligence",
  "finance",
];
const words = (key: string) =>
  key
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages.app.menus) as string;

type Person = {
  modules?: string[];
  /** Everything unless given. */
  perms?: string[];
  scope?: ReadonlySet<string>;
  workforceReports?: boolean;
  approver?: boolean;
};
function build(p: Person = {}) {
  const modules = new Set(p.modules ?? EVERY_MODULE);
  const can = (k: PermissionKey) => (p.perms ? p.perms.includes(k) : true);
  let items = navItemsFor({
    base,
    modules,
    can,
    frontline: false,
    approver: p.approver ?? true,
    seeSettings: can("org.manage"),
    departments: true,
    regulatory: modules.has("regulatory_intelligence") && can("regulatory.view"),
    t: (k) => k,
  });
  if (p.scope)
    items = narrowNav(items, { base, pages: p.scope, homeLabel: "Home", departmentIds: [] });
  const model = shapeNav(items, GROUP_LABELS);
  const gate: MenuGate = { modules, can, workforceReports: p.workforceReports ?? true };
  return {
    model,
    menus: buildMenus({ base, model, gate, scope: p.scope ?? null, t: words }),
    settings: settingsLinks({ base, model, gate, label: "Integrations" }),
  };
}
const paths = (p?: Person) =>
  build(p).menus.flatMap((m) =>
    m.columns.flatMap((c) => c.pages.map((i) => i.href.slice(base.length))),
  );

describe("the menus", () => {
  it("lists the menus, columns and pages of spec section 4 (and Finance, 27/12/2026) in order, for an owner with every module", () => {
    const text = build().menus.map((m) => [
      m.label,
      ...m.columns.map((c) => `${c.label ?? ""}: ${c.pages.map((p) => p.label).join(", ")}`),
    ]);
    expect(text).toEqual([
      [
        "Operations",
        "Every day: Checklists, Tasks, Shift handovers, Briefings, Departments",
        "Problems and repairs: Issues, Maintenance, Equipment",
        "Guides: SOPs",
      ],
      [
        "Food & Beverage",
        "Service: Restaurant, Kitchen, Bar & drinks, Prep list, 86 board, Refusals log",
        "Menus and allergens: Recipes & allergens, Allergy check, Staff menus, Recipe costing",
        "Stock: Stock & ordering, Waste, Order list, Stock deliveries, Stocktakes, Stock suppliers",
      ],
      [
        "Events",
        ": Events, Events calendar, Website enquiries, Event invoices, My event tasks, Event rooms, Event settings",
      ],
      ["Rooms", ": Housekeeping, Assign rooms, Lost property, Room settings"],
      [
        "Spa",
        "Spa day: Spa dashboard, Diary, My spa day, Bookings, Waitlist, Vouchers",
        "Treatments and settings: Treatments, Packages, Spa settings",
      ],
      [
        "HR & Payroll",
        "Rota and time: Rota, Week plan, Rota settings, Shift notice, Clock in and out, My requests, Timesheets, Team requests, Leave and absence, Absence report",
        "Team: Staff, New starters, Onboarding steps, Contracts and hours, HR documents, Joiners and leavers",
        "Growing and listening: Goals and reviews, Surveys and activities, Skills matrix, Qualifications, Hiring, Cases",
        "Pay and plans: Pay & payroll, Sickness cost, HR access log, Pay bands and bonuses, Tips, Benefits, HR plan, HR settings",
      ],
      [
        "Finance",
        ": Finance overview, Profit and loss, Budgets, Cash and bills, Takings, Count a till, Send a bill, CAPEX, Key figures, Finance settings",
      ],
      [
        "Safety & Compliance",
        "Food safety: Food safety, Cleaning, Delivery checks, HACCP plans, Approved suppliers, Inspection records",
        "Audits: Audits, Audit actions",
        "Law and licences: Regulatory Intelligence, Your licences, Martyn's Law",
      ],
      ["Reports", ": Reports, Performance summary, Workforce reports"],
    ]);
  });

  it("has one address per page, never twice", () => {
    const all = paths();
    expect(new Set(all).size).toBe(all.length);
  });

  // [address, module(s), permissions of which one is enough]
  const GATES: [string, string[], string[]][] = [
    ["/maintenance/equipment", ["maintenance"], []],
    ["/eighty-six", ["daily_operations"], []],
    ["/kitchen/prep", ["daily_operations"], ["fnb.prep", "fnb.prep_manage"]],
    ["/bar/refusals", ["daily_operations"], ["fnb.refusals_record", "fnb.refusals_view"]],
    ["/stock/order", ["stock"], ["stock.manage"]],
    ["/stock/suppliers", ["stock"], ["stock.manage"]],
    ["/food-safety/suppliers", ["food_safety"], ["food_safety.record", "food_safety.manage"]],
    ["/events/settings", ["events"], ["events.manage"]],
    ["/housekeeping/setup", ["housekeeping"], ["housekeeping.manage"]],
    ["/rota/leave", ["rota"], ["rota.manage"]],
    ["/approvals/requests", ["rota"], ["rota.manage"]],
    ["/stock/costing", ["stock", "allergens"], ["stock.manage"]],
    ["/stock/deliveries", ["stock"], ["stock.count", "stock.manage"]],
    ["/stock/stocktakes", ["stock"], ["stock.count", "stock.manage"]],
    ["/stock/waste", ["stock"], ["stock.count", "stock.manage"]],
    ["/allergens/check", ["allergens"], []],
    ["/allergens/menus", ["allergens"], ["allergens.manage", "allergens.approve"]],
    [
      "/events/calendar",
      ["events"],
      ["events.view", "events.manage", "events.sheets", "events.menu"],
    ],
    ["/events/enquiries", ["events"], ["events.manage"]],
    ["/events/enquiries", ["events"], ["events.invoices"]],
    ["/events/invoices", ["events"], ["events.invoices"]],
    ["/events/tasks", ["events"], []],
    ["/events/rooms", ["events"], ["events.manage"]],
    ["/housekeeping/assign", ["housekeeping"], ["housekeeping.inspect"]],
    ["/spa/bookings", ["spa"], ["spa.view", "spa.book", "spa.manage", "spa.consult"]],
    ["/spa/waitlist", ["spa"], ["spa.view", "spa.book", "spa.manage", "spa.consult"]],
    ["/spa/packages", ["spa"], ["spa.manage"]],
    ["/spa/vouchers", ["spa"], ["spa.manage", "spa.book"]],
    ["/rota/week-plan", ["rota"], ["rota.manage"]],
    ["/rota/absence", ["rota"], ["rota.manage"]],
    ["/rota/takings", ["rota"], ["takings.manage"]],
    ["/staff/new-starters", ["staff"], ["staff.new_starters"]],
    ["/staff/onboarding", ["staff"], ["staff.manage"]],
    ["/staff/joiners-leavers", ["staff"], ["people.manage"]],
    ["/staff/documents", ["staff", "hr_pay"], ["hr.view"]],
    ["/staff/cases", ["staff", "hr_pay"], ["hr.cases"]],
    ["/staff/hiring", ["staff", "hr_pay"], ["hr.hire", "hr.approve"]],
    ["/rota/people", ["rota"], ["rota.manage"]],
    ["/rota/notice", ["rota"], ["rota.manage"]],
    ["/staff/goals", ["staff", "hr_pay"], ["staff.reviews", "hr.view"]],
    ["/staff/surveys", ["staff", "hr_pay"], ["hr.view"]],
    ["/staff/hr-plan", ["staff", "hr_pay"], ["hr.view"]],
    ["/staff/skills", ["staff"], []],
    ["/staff/competency", ["staff"], ["staff.view"]],
    ["/staff/pay/sickness", ["staff", "hr_pay", "rota"], ["pay.manage"]],
    ["/staff/hr-log", ["staff", "hr_pay"], ["audit.view"]],
    ["/food-safety/cleaning", ["food_safety"], []],
    ["/food-safety/deliveries", ["food_safety"], []],
    ["/food-safety/records", ["food_safety"], ["food_safety.manage"]],
    ["/audits/actions", ["audits"], []],
    ["/regulatory/licences", ["regulatory_intelligence"], ["regulatory.view"]],
    ["/regulatory/martyns-law", ["regulatory_intelligence"], ["regulatory.protect"]],
    ["/reports/performance", ["reporting"], ["reports.view"]],
    ["/finance", ["finance"], ["finance.view"]],
    ["/finance/profit-and-loss", ["finance"], ["finance.view"]],
    ["/finance/budgets", ["finance"], ["finance.view", "finance.budget", "finance.approve_budget"]],
    ["/finance/capex", ["finance"], ["finance.view", "finance.capex", "finance.approve_capex"]],
    ["/finance/key-figures", ["finance"], ["finance.view"]],
    ["/finance/costs", ["finance"], ["finance.view"]],
    ["/finance/count", ["finance"], ["finance.count_till"]],
    ["/finance/send-bill", ["finance"], ["finance.send_bill"]],
  ];
  it.each(GATES)("%s shows only when its module and permission are both there", (p, mods, any) => {
    expect(paths({ modules: mods, perms: any })).toContain(p);
    for (const one of any) expect(paths({ modules: mods, perms: [one] }), one).toContain(p);
    for (const gone of mods)
      expect(paths({ modules: mods.filter((m) => m !== gone), perms: any }), gone).not.toContain(p);
    if (any.length) expect(paths({ modules: mods, perms: [] })).not.toContain(p);
  });

  it("Finance is hidden without finance.view, but for Budgets and CAPEX to those who draft, ask or approve", () => {
    const others = ["finance.bills", "finance.manage"];
    const at = (p: Person) => paths(p).filter((x) => x.startsWith("/finance"));
    expect(at({ perms: [...others, "pay.manage", "org.manage"] })).toEqual([]);
    for (const one of ["finance.budget", "finance.approve_budget"])
      expect(at({ perms: [...others, one] })).toEqual(["/finance/budgets"]);
    for (const one of ["finance.capex", "finance.approve_capex"])
      expect(at({ perms: [...others, one] })).toEqual(["/finance/capex"]);
    expect(at({ perms: [...others, "finance.count_till"] })).toEqual(["/finance/count"]);
    expect(at({ perms: [...others, "finance.send_bill"] })).toEqual(["/finance/send-bill"]);
    expect(at({ perms: [...others, "finance.approve_bills"] })).toEqual(["/finance/costs"]);
    expect(at({ modules: EVERY_MODULE.filter((m) => m !== "finance") })).toEqual([]);
    expect(at({ modules: ["finance"], perms: ["finance.view", "finance.bills"] })).toEqual([
      "/finance",
      "/finance/profit-and-loss",
      "/finance/budgets",
      "/finance/costs",
      "/finance/capex",
      "/finance/key-figures",
      // Set-up, for somebody who may only type sales and read the accounts.
      "/finance/sales",
    ]);
    const manager = at({ modules: ["finance"], perms: ["finance.view", "finance.manage"] });
    expect(manager).toHaveLength(7);
    expect(manager.at(-1)).toBe("/finance/setup");
    // Someone limited to their departments: only the budget they may be asked to fill in, a till to count and a bill to send.
    expect(at({ scope: menuPagesFor({ kinds: ["kitchen", "management"], spa: true }) })).toEqual([
      "/finance/budgets",
      "/finance/count",
      "/finance/send-bill",
    ]);
  });

  it("Cash and bills opens the cash flow for those who may see cash, and the bills for everybody else", () => {
    const at = (perms: PermissionKey[]) =>
      paths({ modules: ["finance"], perms }).filter((x) => /cash-flow|costs/.test(x));
    expect(at(["finance.view"])).toEqual(["/finance/costs"]);
    expect(at(["finance.view", "finance.cash"])).toEqual(["/finance/cash-flow"]);
    expect(at(["finance.cash"])).toEqual([]);
    const { menus } = build({ modules: ["finance"], perms: ["finance.view", "finance.cash"] });
    expect(menuFor(menus, `${base}/finance/costs`)?.menu.key).toBe("finance");
  });

  it("a page inside Finance settings is found by the search box and belongs to it", () => {
    for (const perms of [
      ["finance.view"],
      ["finance.view", "finance.manage"],
    ] as PermissionKey[][]) {
      const { menus, settings } = build({ modules: ["finance"], perms });
      const pages = menus.flatMap(menuPagesOf).flatMap((p) => [p, ...(p.inside ?? [])]);
      const found = menuJumpPages({ menus, settings, pages, settingsLabel: "Settings" });
      for (const path of ["/finance/sales", "/finance/import"]) {
        const hits = found.filter((p) => p.href.endsWith(path));
        expect(
          hits.map((h) => h.group),
          path,
        ).toContain("Finance");
        const at = menuFor(menus, hits[0].href);
        expect(at?.page.label, path).toBe("Finance settings");
      }
    }
  });

  it("Workforce reports shows only with a workforce report to open", () => {
    expect(paths({ modules: ["staff"], perms: [], workforceReports: true })).toContain(
      "/staff/reports",
    );
    expect(paths({ modules: ["staff"], perms: [], workforceReports: false })).not.toContain(
      "/staff/reports",
    );
    expect(paths({ modules: [], perms: [], workforceReports: true })).not.toContain(
      "/staff/reports",
    );
  });

  it("Integrations is a settings link only for people who manage them", () => {
    const has = (p: Person) => build(p).settings.some((l) => l.href.endsWith("/integrations"));
    expect(has({ modules: [], perms: ["integrations.manage"] })).toBe(true);
    expect(has({ modules: ["pms"], perms: ["pms.manage"] })).toBe(true);
    expect(has({ modules: [], perms: ["pms.manage"] })).toBe(false);
    expect(has({ modules: ["pms"], perms: [] })).toBe(false);
    expect(build().settings.at(-1)?.href).toBe("/help");
  });

  it("a menu with no pages is left out, and so is a column with none", () => {
    const { menus } = build({ modules: ["tasks"], perms: [] });
    expect(menus.map((m) => m.key)).toEqual(["operations"]);
    expect(menus[0].columns.map((c) => c.key)).toEqual(["day"]);
  });

  it("a business with only Rota shows HR & Payroll and no empty menu", () => {
    const { menus } = build({ modules: ["rota"], perms: ["rota.manage"] });
    expect(menus.map((m) => m.label)).toEqual(["Operations", "Food & Beverage", "HR & Payroll"]);
    for (const m of menus) for (const c of m.columns) expect(c.pages.length).toBeGreaterThan(0);
  });

  it("nothing is lost: every page of today's menu is in a menu, the settings links or the header", () => {
    const { model, menus, settings } = build();
    const placed = new Set([
      ...menus.flatMap((m) => m.columns.flatMap((c) => c.pages.map((p) => p.href))),
      ...settings.map((s) => s.href),
      ...["", "/today", "/inbox", "/actions", "/approvals", "/assistant"].map((p) => base + p),
    ]);
    expect(
      flattenNav(model, { includeExternal: true })
        .map((i) => i.href)
        .filter((h) => !placed.has(h)),
    ).toEqual([]);
  });

  it("the stock suppliers are in Stock and the approved ones in Food safety", () => {
    const { menus } = build();
    const menu = (p: string) => menuFor(menus, base + p)?.menu.key;
    expect(menu("/stock/suppliers/1")).toBe("fnb");
    expect(menu("/food-safety/suppliers/1")).toBe("safety");
    // Somebody who records food safety but does not manage stock still finds the approved list.
    const recorder = paths({ modules: ["stock", "food_safety"], perms: ["food_safety.record"] });
    expect(recorder).toContain("/food-safety/suppliers");
    expect(recorder).not.toContain("/stock/suppliers");
  });

  it("a kitchen manager gets Prep list and Waste, and no Spa or Rooms menu", () => {
    const scope = menuPagesFor({ kinds: ["kitchen"], spa: false });
    expect(paths({ scope })).toEqual(
      expect.arrayContaining(["/kitchen/prep", "/stock/waste", "/rota/week-plan"]),
    );
    const keys = build({ scope }).menus.map((m) => m.key);
    expect(keys).not.toContain("spa");
    expect(keys).not.toContain("rooms");
    expect(paths({ scope }).filter((p) => !scope.has(p))).toEqual([]);
  });

  it("a spa manager gets Bookings and Waitlist, and no Food & Beverage menu", () => {
    const scope = menuPagesFor({ kinds: [], spa: true });
    expect(paths({ scope })).toEqual(expect.arrayContaining(["/spa/bookings", "/spa/waitlist"]));
    expect(build({ scope }).menus.map((m) => m.key)).not.toContain("fnb");
  });

  it("menuFor picks the longest match", () => {
    const { menus } = build();
    const at = (p: string) => menuFor(menus, base + p)?.menu.key ?? null;
    expect(at("/stock/waste/new")).toBe("fnb");
    expect(at("/rota/takings")).toBe("finance");
    expect(at("/rota/me")).toBe("people");
    expect(at("/rota/clocking")).toBe("people");
    expect(at("/spa/appointments/1")).toBe("spa");
    expect(at("/food-safety/suppliers/1")).toBe("safety");
    expect(at("/staff/reports")).toBe("reports");
    expect(at("/finance/costs")).toBe("finance");
    expect(at("/finance/setup")).toBe("finance");
    expect(at("")).toBeNull();
    expect(at("/settings")).toBeNull();
    expect(menuFor(menus, `${base}/stock/waste/new`)?.page.href).toBe(`${base}/stock/waste`);
  });

  it("an area page underlines the menu it belongs to", () => {
    const { menus } = build();
    const at = (p: string) => openMenuKey(menus, base + p);
    for (const slug of Object.values(AREA_SLUGS))
      expect(
        menus.map((m) => m.key),
        slug,
      ).toContain(at(`/areas/${slug}`));
    expect(at("/areas/food-beverage")).toBe("fnb");
    expect(at("/areas/intelligence")).toBe("reports");
    expect(at("/areas/finance")).toBe("finance");
    // Labour and pay without the Finance module: those pages are in HR & Payroll.
    const without = build({ modules: EVERY_MODULE.filter((m) => m !== "finance") }).menus;
    expect(openMenuKey(without, `${base}/areas/finance`)).toBe("people");
    // Takings alone is in the Finance menu too, but labour and pay are still in HR & Payroll.
    expect(without.find((m) => m.key === "finance")?.columns[0].pages.map((p) => p.label)).toEqual([
      "Takings",
    ]);
    expect(at("/areas/unknown")).toBeNull();
    expect(at("/stock/waste/new")).toBe("fnb");
  });

  it("every address in the map has a page file", () => {
    for (const p of MENU_ADDRESSES)
      expect(existsSync(join(process.cwd(), "src/app/app/[orgSlug]", p, "page.tsx")), p).toBe(true);
  });
});
