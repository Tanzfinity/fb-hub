import { describe, expect, it } from "vitest";
import { limitsFrom, type LimitRow } from "@/core/department-limits";
import { reportAccess } from "./access";
import type { ReportScope } from "./context";

const row = (location_id: string, stock: boolean) => ({ location_id, stock }) as LimitRow;
const a = { id: "a", name: "Hotel" };
const b = { id: "b", name: "Inn" };
const scope = (...locations: { id: string; name: string }[]) =>
  ({ locations, propertyLabel: "All properties" }) as unknown as ReportScope;
const limits = limitsFrom({ rows: [row("a", true), row("b", false)] });

describe("reportAccess", () => {
  it("leaves reports without a department's work alone", () => {
    expect(reportAccess({}, limitsFrom({ failed: true }), scope(b)).state).toBe("open");
  });

  it("refuses another department's property rather than showing nothing", () => {
    expect(reportAccess({ area: "stock" }, limits, scope(b))).toEqual({ state: "notYours" });
    expect(reportAccess({ area: "stock" }, limits, scope(a)).state).toBe("open");
  });

  it("narrows all properties to the person's own and names them", () => {
    const r = reportAccess({ area: "stock" }, limits, scope(a, b));
    expect(r.state === "open" && r.scope.locations.map((l) => l.id)).toEqual(["a"]);
    expect(r.state === "open" && r.scope.propertyLabel).toBe("Hotel");
  });

  it("says when it could not be checked", () => {
    expect(reportAccess({ area: "stock" }, limitsFrom({ failed: true }), scope(a)).state).toBe(
      "failed",
    );
  });
});
