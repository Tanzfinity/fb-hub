import { describe, expect, it } from "vitest";
import { menuPagesFor, type MenuScope } from "@/core/department-menu";
import { trailFor } from "./breadcrumb-trail";
import { buildMenus, menuJumpPages, menuPagesOf } from "./menu-map";
import { menuWord } from "./test-menus";
import {
  areaBySlug,
  areaTabs,
  flattenNav,
  isDepartmentPage,
  isNavItemActive,
  narrowNav,
  navItemsFor,
  shapeNav,
  type NavModel,
} from "./nav-model";
import { activePhoneTab, phoneTabs } from "./phone-tabs";
import { pinsFor } from "./pins";
import { ALL_MODULES, GROUP_LABELS, NAV_FIXTURES } from "./test-nav-model";
import { pageReadsActionCentre } from "./tab-counts";

const BASE = "/app/x";
const OWN = "6f1c1d3e-8a3b-4c4f-9a43-2a3a3f0e1a11";

/** The widest menu a department manager could be offered, narrowed to `scope`. */
function narrowed(scope: MenuScope, departments = 1) {
  const items = navItemsFor({
    base: BASE,
    modules: new Set([...ALL_MODULES, "housekeeping", "spa", "hr_pay"]),
    can: () => true,
    frontline: false,
    approver: true,
    seeSettings: true,
    departments: true,
    reports: true,
    regulatory: true,
    t: (k) => k,
  });
  return shapeNav(
    narrowNav(items, {
      base: BASE,
      pages: menuPagesFor(scope, departments),
      homeLabel: "Home",
      departmentIds: [OWN],
    }),
    GROUP_LABELS,
  );
}
/** The word menus for the same person. */
const menusOf = (model: NavModel, scope: MenuScope | null) =>
  buildMenus({
    base: BASE,
    model,
    gate: {
      modules: new Set([...ALL_MODULES, "housekeeping", "spa", "hr_pay"]),
      can: () => true,
      workforceReports: true,
    },
    scope: scope ? menuPagesFor(scope) : null,
    t: menuWord,
  });
const kitchen = narrowed({ kinds: ["kitchen"], spa: false });
const spa = narrowed({ kinds: ["other"], spa: true }, 2);
const paths = (m: typeof kitchen) => flattenNav(m).map((i) => i.href.slice(BASE.length));

describe("a department manager's menu", () => {
  it("lists only their pages, everywhere the menu is used", () => {
    expect(paths(kitchen)).toEqual(expect.arrayContaining(["", "/kitchen", "/food-safety"]));
    for (const other of ["/today", "/restaurant", "/bar", "/spa", "/housekeeping", "/maintenance"])
      expect(paths(kitchen), other).not.toContain(other);
    expect(paths(spa)).toEqual(expect.arrayContaining(["/spa/diary", "/departments"]));
    expect(paths(spa)).not.toContain("/food-safety");

    expect(menusOf(spa, { kinds: ["other"], spa: true }).map((m) => m.key)).not.toContain("fnb");
    const menus = menusOf(kitchen, { kinds: ["kitchen"], spa: false });
    const pages = [...flattenNav(kitchen), ...menus.flatMap(menuPagesOf)];
    const jump = menuJumpPages({ menus, settings: [], pages, settingsLabel: "Settings" }).map(
      (p) => p.href,
    );
    // The search box also finds pages that are only in the new menus.
    expect(jump).toContain(`${BASE}/stock/waste`);
    expect(jump).toContain(`${BASE}/kitchen`);
    expect(jump).not.toContain(`${BASE}/restaurant`);
  });

  it("keeps Settings and Help, and says Home instead of Overview at the same address", () => {
    expect(kitchen.footer.map((f) => f.href)).toContain("/help");
    expect(kitchen.pinned[0]).toMatchObject({ href: BASE, label: "Home" });
    expect(pinsFor(flattenNav(kitchen), BASE, null).map((p) => p.label)).toEqual([
      "Home",
      "myWork",
      "rota",
    ]);
  });

  it("opens an area page only for an area in the menu", () => {
    expect(areaBySlug(kitchen, "food-beverage")).toBeDefined();
    expect(areaBySlug(kitchen, "rooms")).toBeUndefined();
    expect(areaBySlug(kitchen, "finance")).toBeUndefined();
    expect(areaBySlug(spa, "food-beverage")).toBeUndefined();
  });

  it("lights Home on the home and on their own department's page only", () => {
    const labels = {
      home: "Home",
      today: "Today",
      tasks: "Tasks",
      myWork: "My work",
      rota: "Rota",
      menu: "Menu",
      checklists: "Checklists",
      clock: "Clock",
      me: "Me",
    };
    const tabs = phoneTabs(spa, BASE, labels, { level: "department" });
    expect(tabs[0]).toMatchObject({ href: BASE, label: "Home" });
    expect(activePhoneTab(tabs, BASE)).toBe(0);
    expect(activePhoneTab(tabs, `${BASE}/departments/${OWN}`)).toBe(0);
    expect(activePhoneTab(tabs, `${BASE}/departments/another`)).toBe(tabs.length - 1);
    expect(activePhoneTab(tabs, `${BASE}/tasks/1`)).toBe(tabs.length - 1);
    const lit = flattenNav(spa).filter((i) => isNavItemActive(i, `${BASE}/departments/${OWN}`));
    expect(lit.map((i) => i.href)).toEqual([BASE]);
  });
});

describe("the home and department pages", () => {
  const dept = `${BASE}/departments/${OWN}`;
  const owner = shapeNav(
    navItemsFor({
      ...NAV_FIXTURES["(a) everything on, owner"],
      base: BASE,
      modules: new Set(ALL_MODULES),
      can: () => true,
      departments: true,
      t: (k) => k,
    }),
    GROUP_LABELS,
  );

  it("have no area tabs (which would read the Action Centre again) and no breadcrumbs", () => {
    for (const [model, scope] of [
      [owner, null],
      [spa, { kinds: ["other"], spa: true }],
    ] as const)
      for (const p of [BASE, dept]) {
        expect(areaTabs(model, p), p).toBeNull();
        expect(
          trailFor(menusOf(model, scope && { ...scope, kinds: [...scope.kinds] }), p),
          p,
        ).toEqual([]);
      }
  });
  it("leave the list of departments and pages below other addresses as they were", () => {
    expect(isDepartmentPage(`${BASE}/departments`)).toBe(false);
    expect(isDepartmentPage(`${BASE}/departments/a/b`)).toBe(false);
    expect(areaTabs(owner, `${BASE}/departments`)?.key).toBe("operations");
    expect(trailFor(menusOf(owner, null), `${BASE}/tasks/1`)).not.toEqual([]);
  });
});

describe("pageReadsActionCentre", () => {
  it("knows the pages that read the Action Centre themselves", () => {
    for (const p of ["", "/areas/people", "/actions", "/sops", "/inbox", "/today"])
      expect(pageReadsActionCentre(BASE + p), p).toBe(true);
    for (const p of ["/tasks", "/sops/1", "/rota"])
      expect(pageReadsActionCentre(BASE + p), p).toBe(false);
  });
});
