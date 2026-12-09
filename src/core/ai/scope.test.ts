import { describe, expect, it } from "vitest";
import { DEPT_KITCHEN, ORG_A, PERSONAS, fakeDb } from "./eval/harness";
import { atLeast, deriveDepartmentScope, resolveDepartmentScope } from "./scope";

const KITCHEN = [{ department_id: DEPT_KITCHEN }];

describe("Workspace level from permissions and assignments (never role names)", () => {
  it("management: reports.view, a management-grade manage permission and no department limit", () => {
    const s = deriveDepartmentScope(
      new Set(["locations.access_all", "reports.view", "rota.manage"]),
      [],
    );
    expect(s).toMatchObject({ workspaceLevel: "management", allDepartments: true });
    expect(
      deriveDepartmentScope(new Set(["reports.view", "staff.manage"]), [{ department_id: null }])
        .workspaceLevel,
    ).toBe("management");
  });

  it("reports.view and access to every property without a manage permission is staff", () => {
    expect(
      deriveDepartmentScope(new Set(["locations.access_all", "reports.view"]), []).workspaceLevel,
    ).toBe("staff");
  });

  it("an assignment with no department reads as every department there (can_access_department)", () => {
    const s = deriveDepartmentScope(new Set(["reports.view", "rota.manage"]), [
      { department_id: null },
    ]);
    expect(s).toMatchObject({ workspaceLevel: "management", allDepartments: true });
  });

  it("a manage permission without reports.view is never above staff", () => {
    for (const assignments of [[{ department_id: null }], KITCHEN]) {
      expect(deriveDepartmentScope(new Set(["rota.manage"]), assignments).workspaceLevel).toBe(
        "staff",
      );
    }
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
      const s = deriveDepartmentScope(new Set(["reports.view", key]), [{ department_id: null }]);
      expect(s.workspaceLevel, key).toBe("department");
    }
  });

  it("departments.access_all alone does not make management (only an unscoped assignment or locations.access_all does)", () => {
    const s = deriveDepartmentScope(
      new Set(["departments.access_all", "reports.view", "rota.manage"]),
      KITCHEN,
    );
    expect(s).toMatchObject({ workspaceLevel: "department", allDepartments: true });
  });

  it("reports.view, a manage permission and a department assignment is a department manager of it", () => {
    const s = deriveDepartmentScope(
      new Set(["reports.view", "rota.manage", "checklists.complete"]),
      KITCHEN,
    );
    expect(s.workspaceLevel).toBe("department");
    expect(s.allDepartments).toBe(false);
    expect([...s.managedDepartmentIds]).toEqual([DEPT_KITCHEN]);
  });

  it("a team member is staff and manages nothing", () => {
    const s = deriveDepartmentScope(
      new Set(["checklists.complete", "assistant.ask", "rota.view"]),
      KITCHEN,
    );
    expect(s.workspaceLevel).toBe("staff");
    expect([...s.departmentIds]).toEqual([DEPT_KITCHEN]);
    expect(s.managedDepartmentIds.size).toBe(0);
  });

  it("manage permissions with no assignment at all is staff (nothing to manage)", () => {
    expect(deriveDepartmentScope(new Set(["reports.view", "rota.manage"]), []).workspaceLevel).toBe(
      "staff",
    );
  });

  it("levels are ordered staff < department < management", () => {
    expect(atLeast("management", "department")).toBe(true);
    expect(atLeast("department", "management")).toBe(false);
    expect(atLeast("staff", "department")).toBe(false);
    expect(atLeast("staff", "staff")).toBe(true);
  });
});

describe("resolveDepartmentScope (adapter for the workspace)", () => {
  const ws = {
    organisation: { id: ORG_A },
    membershipId: "m-staff",
    permissions: PERSONAS.staff.permissions,
  };

  it("without workspace fields: reads the person's own assignments once, under RLS", async () => {
    const { db, calls } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(ws, db);
    expect(s.workspaceLevel).toBe("staff");
    expect([...s.departmentIds]).toEqual([DEPT_KITCHEN]);
    expect(s.departmentNames).toEqual(["Kitchen"]);
    const reads = calls.filter((c) => c.name === "employee_assignments");
    expect(reads).toHaveLength(1);
    expect(reads[0].args).toMatchObject({
      eq: { organisation_id: ORG_A, membership_id: "m-staff" },
    });
  });

  it("with workspace fields: uses their departments (the level is still checked against the permissions)", async () => {
    const { db } = fakeDb(PERSONAS.staff);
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
  });

  it("a looser level from the workspace is capped at the level the permissions give (slipped reports.view)", async () => {
    // workspace_context() calls access_all + any lead key 'management'; the AI rule is stricter.
    const slipped = new Set([
      ...PERSONAS.staff.permissions,
      "reports.view",
      "departments.access_all",
    ]);
    const { db, calls } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(
      {
        ...ws,
        permissions: slipped,
        workspaceLevel: "management",
        departmentIds: [DEPT_KITCHEN],
        managedDepartmentIds: [DEPT_KITCHEN],
      },
      db,
    );
    expect(s.workspaceLevel).toBe("staff");
    expect(s.managedDepartmentIds.size).toBe(0);
    expect(calls.filter((c) => c.name === "employee_assignments")).toHaveLength(1);
  });

  it("the workspace level is kept when the permissions give at least as much", async () => {
    const manager = new Set([...PERSONAS.staff.permissions, "reports.view", "rota.manage"]);
    const { db } = fakeDb(PERSONAS.staff);
    const s = await resolveDepartmentScope(
      {
        ...ws,
        permissions: manager,
        workspaceLevel: "department",
        departmentIds: [DEPT_KITCHEN],
        managedDepartmentIds: [DEPT_KITCHEN],
      },
      db,
    );
    expect(s.workspaceLevel).toBe("department");
    expect([...s.managedDepartmentIds]).toEqual([DEPT_KITCHEN]);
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
