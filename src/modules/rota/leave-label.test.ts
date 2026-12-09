import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { leaveLabel, leaveTypeNames } from "./leave-label";

const names = leaveTypeNames([
  { id: "t-hol", name: "Holiday leave" },
  { id: "t-ssp", name: "Statutory sick leave" },
  { id: "t-mat", name: "Maternity leave" },
]);

describe("leave blocks show the leave type (owner decision M5, 09/12/2026)", () => {
  it("names the type, including sickness and maternity, never a generic word", () => {
    expect(leaveLabel({ leave_type_id: "t-ssp" }, names, "Leave")).toBe("Statutory sick leave");
    expect(leaveLabel({ leave_type_id: "t-mat" }, names, "Leave")).toBe("Maternity leave");
    expect(leaveLabel({ leave_type_id: "t-hol" }, names, "Leave")).toBe("Holiday leave");
  });

  it("falls back only when the type cannot be read", () => {
    expect(leaveLabel({ leave_type_id: null }, names, "Leave")).toBe("Leave");
    expect(leaveLabel({ leave_type_id: "gone" }, names, "Other")).toBe("Other");
    expect(leaveLabel({}, leaveTypeNames(null), "Leave")).toBe("Leave");
  });

  it("the range view and the print view label leave by its type, not by a generic word", () => {
    const read = (p: string) =>
      readFileSync(join(process.cwd(), "src/app/app/[orgSlug]/rota", p), "utf8");
    const range = read("range/page.tsx");
    expect(range).toContain("leave_type_id");
    expect(range).toContain("leaveLabel(");
    const print = read("print/page.tsx");
    // The type is no longer behind the "show reasons" option.
    expect(print).not.toMatch(/showReasons \? ` · \$\{leave\.type_name/);
    expect(print).toContain("leaveLabel(");
  });

  it("a pending request on the grid names its type too", () => {
    const board = readFileSync(
      join(process.cwd(), "src/modules/rota/components/rota-board.tsx"),
      "utf8",
    );
    expect(board).not.toContain('leave.label || t("onLeave") : t("leaveRequestedShort")');
    expect(board).toContain('t("leaveTypeAsked", { type: leave.label })');
  });
});
