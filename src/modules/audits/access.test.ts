import { describe, expect, it } from "vitest";
import type { PermissionKey } from "@/core/permissions";
import { canChangeAudit } from "./access";

const who = (o: { keys?: PermissionKey[]; assigned?: string[]; whole?: string[] } = {}) => ({
  user: { id: "me" },
  permissions: new Set<PermissionKey>(o.keys ?? ["audits.manage"]),
  assignedLocationIds: new Set(o.assigned ?? ["A"]),
  departmentKinds: new Set<string>(["other"]),
  wholePropertyLocationIds: new Set(o.whole ?? []),
});

describe("canChangeAudit", () => {
  it("lets a department manager change only what they started or made", () => {
    expect(canChangeAudit(who(), "A", "somebody")).toBe(false);
    expect(canChangeAudit(who(), "A", null)).toBe(false);
    expect(canChangeAudit(who(), "A", "me")).toBe(true);
  });

  it("lets people who cover the whole property change everything there, and nowhere else", () => {
    const gm = who({ whole: ["A"], assigned: ["A", "B"] });
    expect(canChangeAudit(gm, "A", "somebody")).toBe(true);
    expect(canChangeAudit(gm, "B", "somebody")).toBe(false);
    const all = who({ keys: ["audits.manage", "departments.access_all"] });
    expect(canChangeAudit(all, "A", null)).toBe(true);
  });

  it("keeps templates for every property to people who work at every property", () => {
    expect(canChangeAudit(who({ whole: ["A"] }), null, "me")).toBe(false);
    const owner = who({ keys: ["audits.manage", "locations.access_all"], assigned: [] });
    expect(canChangeAudit(owner, null, null)).toBe(true);
    expect(canChangeAudit(owner, "A", null)).toBe(true);
  });

  it("asks for audits.manage first", () => {
    expect(canChangeAudit(who({ keys: ["audits.conduct"], whole: ["A"] }), "A", "me")).toBe(false);
  });
});
