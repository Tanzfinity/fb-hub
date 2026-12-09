import { describe, expect, it } from "vitest";
import { DEPT_KITCHEN, ORG_A, PERSONAS, fakeDb } from "./eval/harness";
import { levelFromRule } from "./eval/level-rule";
import { atLeast, deriveDepartmentScope, resolveDepartmentScope } from "./scope";

const KITCHEN = [{ department_id: DEPT_KITCHEN }];
const WHOLE = [{ department_id: null }];

/**
 * The level rule itself is SQL (private.workspace_level, 20261210600200), tested by
 * supabase/tests/workspace_level_test.sql. These cases pin its test mirror (levelFromRule), which
 * the AI fixtures use, to the same matrix (docs/SECURITY.md §1af).
 */
describe("The single level rule (test mirror of private.workspace_level)", () => {
  it("management: reports.view, a management-grade key and no department limit", () => {
    expect(
      levelFromRule(new Set(["locations.access_all", "reports.view", "rota.manage"]), []),
    ).toBe("management");
    expect(levelFromRule(new Set(["reports.view", "staff.manage"]), WHOLE)).toBe("management");
  });

  it("reports.view and every property without a manage key is staff", () => {
    expect(levelFromRule(new Set(["locations.access_all", "reports.view"]), [])).toBe("staff");
  });

  it("a manage key without reports.view is never above staff (the hr_payroll template)", () => {
    const hr = new Set([
      "locations.access_all",
      "departments.access_all",
      "people.view",
      "staff.manage",
      "hr.view",
      "pay.manage",
    ]);
    expect(levelFromRule(hr, KITCHEN)).toBe("staff");
    for (const a of [WHOLE, KITCHEN])
      expect(levelFromRule(new Set(["rota.manage"]), a)).toBe("staff");
  });

  it("supervisor-grade keys give at most department level, even with no department", () => {
    for (const key of [
      "tasks.manage",
      "incidents.manage",
      "actions.manage",
      "actions.resolve",
      "briefings.publish",
      "handovers.acknowledge",
    ]) {
      expect(levelFromRule(new Set(["reports.view", key]), WHOLE), key).toBe("department");
    }
  });

  it("departments.access_all alone does not make management (decision I1)", () => {
    expect(
      levelFromRule(new Set(["departments.access_all", "reports.view", "rota.manage"]), KITCHEN),
    ).toBe("department");
  });

  it("a rota manager with reports.view and a department is department level (review c5)", () => {
    expect(levelFromRule(new Set(["reports.view", "rota.manage"]), KITCHEN)).toBe("department");
  });

  it("people.view and the Settings keys are not lead keys (review M4)", () => {
    expect(levelFromRule(new Set(["reports.view", "people.view"]), KITCHEN)).toBe("staff");
    expect(
      levelFromRule(new Set(["reports.view", "modules.manage", "roles.manage"]), KITCHEN),
    ).toBe("staff");
  });

  it("manage keys with no assignment and no property run nothing: staff", () => {
    expect(levelFromRule(new Set(["reports.view", "rota.manage"]), [])).toBe("staff");
    expect(
      levelFromRule(new Set(["reports.view", "rota.manage", "departments.access_all"]), []),
    ).toBe("staff");
  });

  it("levels are ordered staff < department < management", () => {
    expect(atLeast("management", "department")).toBe(true);
    expect(atLeast("department", "management")).toBe(false);
    expect(atLeast("staff", "department")).toBe(false);
    expect(atLeast("staff", "staff")).toBe(true);
  });
});

describe("deriveDepartmentScope (departments only; the level is given)", () => {
  it("keeps the level it is given and manages the assigned departments above staff", () => {
    const s = deriveDepartmentScope(
      new Set(["reports.view", "rota.manage"]),
      KITCHEN,
      "department",
    );
    expect(s).toMatchObject({ workspaceLevel: "department", allDepartments: false });
    expect([...s.managedDepartmentIds]).toEqual([DEPT_KITCHEN]);
  });

  it("at staff level manages nothing, whatever the permissions", () => {
    const s = deriveDepartmentScope(new Set(["reports.view", "rota.manage"]), KITCHEN, "staff");
    expect(s.workspaceLevel).toBe("staff");
    expect([...s.departmentIds]).toEqual([DEPT_KITCHEN]);
    expect(s.managedDepartmentIds.size).toBe(0);
  });

  it("an assignment with no department reads as every department there (can_access_department)", () => {
    expect(deriveDepartmentScope(new Set(), WHOLE, "staff").allDepartments).toBe(true);
    expect(
      deriveDepartmentScope(new Set(["departments.access_all"]), KITCHEN, "staff").allDepartments,
    ).toBe(true);
  });
});

describe("resolveDepartmentScope (adapter for the workspace)", () => {
  const ws = {
    organisation: { id: ORG_A },
    membershipId: "m-staff",
    permissions: PERSONAS.staff.permissions,
  };

  it("without workspace departments: reads the person's own assignments once, under RLS", async () => {
    const { db, calls } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope({ ...ws, workspaceLevel: "staff" }, db);
    expect(s.workspaceLevel).toBe("staff");
    expect([...s.departmentIds]).toEqual([DEPT_KITCHEN]);
    expect(s.departmentNames).toEqual(["Kitchen"]);
    const reads = calls.filter((c) => c.name === "employee_assignments");
    expect(reads).toHaveLength(1);
    expect(reads[0].args).toMatchObject({
      eq: { organisation_id: ORG_A, membership_id: "m-staff" },
    });
  });

  it("a missing or unknown level is staff (fails closed)", async () => {
    for (const workspaceLevel of [undefined, "owner", 3]) {
      const { db } = fakeDb(PERSONAS.staff);
      const s = await resolveDepartmentScope(
        {
          ...ws,
          workspaceLevel,
          departmentIds: [DEPT_KITCHEN],
          managedDepartmentIds: [DEPT_KITCHEN],
        },
        db,
      );
      expect(s.workspaceLevel).toBe("staff");
      expect(s.managedDepartmentIds.size).toBe(0);
    }
  });

  it("with workspace fields: uses their departments and does not read assignments", async () => {
    const { db, calls } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(
      {
        ...ws,
        permissions: new Set([...PERSONAS.staff.permissions, "reports.view", "rota.manage"]),
        workspaceLevel: "department",
        departmentIds: new Set([DEPT_KITCHEN]),
        managedDepartmentIds: [DEPT_KITCHEN],
      },
      db,
    );
    expect(s.workspaceLevel).toBe("department");
    expect([...s.managedDepartmentIds]).toEqual([DEPT_KITCHEN]);
    // No flag from the workspace: only the permissions open every department.
    expect(s.allDepartments).toBe(false);
    expect(calls.filter((c) => c.name === "employee_assignments")).toHaveLength(0);
  });

  it("the workspace level is the single source: used as given, never recomputed or capped", async () => {
    // Before 09/12/2026 the AI took the lower of this and its own rule. The SQL rule is now the
    // only rule (and already needs reports.view and a manage key), so the level is used as is.
    const { db } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(
      {
        ...ws,
        workspaceLevel: "management",
        departmentIds: [DEPT_KITCHEN],
        managedDepartmentIds: [DEPT_KITCHEN],
      },
      db,
    );
    expect(s.workspaceLevel).toBe("management");
    expect([...s.managedDepartmentIds]).toEqual([DEPT_KITCHEN]);
  });

  it("a fallback level (database without the level migration) is staff for the AI (review S, N1)", async () => {
    const { db } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(
      {
        ...ws,
        workspaceLevel: "management",
        workspaceLevelFromDatabase: false,
        departmentIds: [DEPT_KITCHEN],
        managedDepartmentIds: [DEPT_KITCHEN],
      },
      db,
    );
    expect(s.workspaceLevel).toBe("staff");
    expect(s.managedDepartmentIds.size).toBe(0);
  });

  it("a staff level from the workspace never carries managed departments", async () => {
    const { db } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(
      {
        ...ws,
        workspaceLevel: "staff",
        departmentIds: [DEPT_KITCHEN],
        managedDepartmentIds: [DEPT_KITCHEN],
      },
      db,
    );
    expect(s.managedDepartmentIds.size).toBe(0);
  });
});
