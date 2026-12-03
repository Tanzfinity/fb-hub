import { describe, expect, it } from "vitest";
import { planningScope, plansDepartment } from "./scope";

describe("planningScope", () => {
  it("plans every department with an access-all permission", () => {
    const s = planningScope(true, [{ department_id: "kitchen" }]);
    expect(s.all).toBe(true);
    expect(plansDepartment(s, "bar")).toBe(true);
    expect(plansDepartment(s, null)).toBe(true);
  });

  it("plans every department with a whole-property assignment", () => {
    const s = planningScope(false, [{ department_id: null }]);
    expect(s.all).toBe(true);
  });

  it("limits a department manager to their departments", () => {
    const s = planningScope(false, [{ department_id: "kitchen" }]);
    expect(s).toEqual({ all: false, departmentIds: ["kitchen"] });
    expect(plansDepartment(s, "kitchen")).toBe(true);
    expect(plansDepartment(s, "bar")).toBe(false);
    expect(plansDepartment(s, null)).toBe(false);
  });

  it("opens a second department when assigned to it", () => {
    const s = planningScope(false, [
      { department_id: "kitchen" },
      { department_id: "bar" },
      { department_id: "kitchen" },
    ]);
    expect(s.departmentIds).toEqual(["kitchen", "bar"]);
    expect(plansDepartment(s, "bar")).toBe(true);
  });

  it("plans nothing without an assignment", () => {
    const s = planningScope(false, []);
    expect(plansDepartment(s, "kitchen")).toBe(false);
  });
});
