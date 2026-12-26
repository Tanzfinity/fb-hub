import { describe, expect, it } from "vitest";
import type { Workspace } from "@/core/tenancy";
import type { PermissionKey } from "@/core/permissions";
import type { ModuleKey } from "@/core/modules";
import { reportCatalogue } from "./report-catalogue";

const ALL_MODULES: ModuleKey[] = [
  "reporting",
  "food_safety",
  "allergens",
  "staff",
  "rota",
  "time_attendance",
  "hr_pay",
];
const OWNER: PermissionKey[] = [
  "reports.view",
  "staff.view",
  "rota.manage",
  "time.manage",
  "pay.manage",
];

function ws(modules: ModuleKey[], permissions: PermissionKey[], aal: "aal1" | "aal2"): Workspace {
  return {
    user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal, isAnonymous: false },
    organisation: { id: "org", slug: "oak", name: "Oakmere" },
    permissions: new Set(permissions),
    enabledModules: new Set(modules),
  } as unknown as Workspace;
}
const period = { from: "2026-12-04", to: "2026-12-10" };
const keys = (groups: ReturnType<typeof reportCatalogue>) =>
  groups.map((g) => [g.key, g.cards.map((c) => c.key)]);

describe("reportCatalogue", () => {
  it("gives an owner with two-step sign-in every report, grouped, with downloads", () => {
    const groups = reportCatalogue(ws(ALL_MODULES, OWNER, "aal2"), period);
    expect(keys(groups)).toEqual([
      ["operations", ["operations"]],
      ["foodSafety", ["foodSafety", "allergens"]],
      ["people", ["workforce", "competency"]],
      ["rotaTime", ["rota", "timesheets"]],
      ["pay", ["payroll", "labourCost"]],
    ]);
    const cards = groups.flatMap((g) => g.cards);
    expect(cards.every((c) => !c.locked && c.downloads !== null)).toBe(true);
  });

  it("builds links under the business and passes the period to reports that use it", () => {
    const cards = reportCatalogue(ws(ALL_MODULES, OWNER, "aal2"), period).flatMap((g) => g.cards);
    const ops = cards.find((c) => c.key === "operations")!;
    expect(ops.open).toBe("/app/oak/reports/summary");
    expect(ops.downloads!.pdf).toBe(
      "/app/oak/reports/export?period=custom&from=2026-12-04&to=2026-12-10&format=pdf",
    );
    const rota = cards.find((c) => c.key === "rota")!;
    expect(rota.usesPeriod).toBe(false);
    expect(rota.downloads!.xlsx).toBe("/app/oak/rota/export?format=xlsx");
    const pay = cards.find((c) => c.key === "payroll")!;
    expect(pay.downloads!.csv).toBe(
      "/app/oak/staff/pay/export?from=2026-12-04&to=2026-12-10&format=csv",
    );
  });

  it("locks the Pay cards without two-step sign-in: shown, but no download links", () => {
    const groups = reportCatalogue(ws(ALL_MODULES, OWNER, "aal1"), period);
    const pay = groups.find((g) => g.key === "pay")!;
    expect(pay.cards.map((c) => c.key)).toEqual(["payroll", "labourCost"]);
    expect(pay.cards.every((c) => c.locked && c.downloads === null)).toBe(true);
    const others = groups.filter((g) => g.key !== "pay").flatMap((g) => g.cards);
    expect(others.every((c) => !c.locked)).toBe(true);
  });

  it("never shows Pay without pay permission, even with two-step sign-in", () => {
    const perms = OWNER.filter((p) => p !== "pay.manage");
    const groups = reportCatalogue(ws(ALL_MODULES, perms, "aal2"), period);
    expect(groups.map((g) => g.key)).not.toContain("pay");
  });

  it("gives a team member only the allergen chart (any member may open it)", () => {
    expect(keys(reportCatalogue(ws(ALL_MODULES, [], "aal1"), period))).toEqual([
      ["foodSafety", ["allergens"]],
    ]);
  });

  it("gives a time.manage-only person workforce and timesheets, and drops empty groups", () => {
    const groups = reportCatalogue(ws(ALL_MODULES, ["time.manage"], "aal1"), period);
    expect(keys(groups)).toEqual([
      ["foodSafety", ["allergens"]],
      ["people", ["workforce"]],
      ["rotaTime", ["timesheets"]],
    ]);
  });

  it("offers the profit and loss with finance.view, locked until two-step sign-in", () => {
    const at = (aal: "aal1" | "aal2", perms: PermissionKey[] = ["finance.view"]) =>
      reportCatalogue(ws(["finance"], perms, aal), period);
    expect(keys(at("aal2"))).toEqual([["finance", ["profitLoss"]]]);
    expect(at("aal1")[0].cards[0]).toMatchObject({ locked: true, downloads: null });
    expect(at("aal2", ["pay.manage", "reports.view"])).toEqual([]);
  });

  it("follows the modules: no food safety card without Food safety, nothing without modules", () => {
    const noFood = ALL_MODULES.filter((m) => m !== "food_safety" && m !== "allergens");
    const groups = reportCatalogue(ws(noFood, OWNER, "aal2"), period);
    expect(groups.map((g) => g.key)).not.toContain("foodSafety");
    expect(reportCatalogue(ws([], OWNER, "aal2"), period)).toEqual([]);
  });
});
