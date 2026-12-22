import { describe, expect, it } from "vitest";
import { AREA_KINDS, type WorkArea } from "@/core/department-limits";
import { menuPagesFor } from "@/core/department-menu";
import { cardsForKind, quickButtons, type DepartmentCardKey } from "./cards";

/**
 * A department page is opened by its own people and whole-property people. So its cards need no
 * second check, as long as a card about limited work is only on a page of a department that does
 * that work (private.rls_*_locations in the database). This fails if one is added elsewhere.
 */
const LIMITED: Partial<Record<DepartmentCardKey, WorkArea>> = {
  stock: "stock",
  refusals: "refusals",
  jobs: "maintenance",
  services: "maintenance",
};
const KINDS = [
  "kitchen",
  "foh",
  "bar",
  "housekeeping",
  "events",
  "maintenance",
  "management",
  "reception",
  "other",
];
const everyone = {
  enabledModules: new Set(["stock", "daily_operations", "maintenance", "rota", "food_safety"]),
  permissions: new Set(["stock.manage", "fnb.refusals_record", "maintenance.report"]),
};

describe("limited work on department pages", () => {
  it.each(KINDS)("%s has only the limited cards its people may see", (kind) => {
    for (const card of cardsForKind(kind)) {
      const area = LIMITED[card];
      if (area) expect(AREA_KINDS[area], `${card} on ${kind}`).toContain(kind);
    }
  });

  it.each(KINDS)("%s is offered stock and costs only where its people run them", (kind) => {
    const runsStock = AREA_KINDS.stock!.includes(kind);
    const pages = menuPagesFor({ kinds: [kind], spa: false });
    if (!runsStock) {
      expect(pages.has("/stock")).toBe(false);
      expect(pages.has("/stock/suppliers")).toBe(false);
      expect(quickButtons(kind, everyone, "d", "2026-12-22").map((b) => b.key)).not.toContain(
        "stock",
      );
    }
    expect([...pages].filter((p) => p.startsWith("/regulatory"))).toEqual([]);
    expect(pages.has("/rota/takings")).toBe(false);
  });
});
