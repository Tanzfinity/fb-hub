import { describe, expect, it, vi } from "vitest";
import { deriveDepartmentScope, type AssignmentRow } from "../scope";
import { copilotRegistry } from "../tools/operational";
import { permittedTools, runToolCall } from "../tools/policy";
import type { ToolScope } from "../tools/registry";
import { DEPT_KITCHEN, LOC_1, PERSONAS, fakeDb } from "./harness";
import { levelFromRule } from "./level-rule";

vi.mock("server-only", () => ({}));

/**
 * End to end, from a permission set and the person's own assignments, to the tools the Copilot
 * registry offers. Nothing here sets a workspace level by hand: the level is the one the single
 * SQL rule (private.workspace_level, 20261210600200) gives, through its test mirror
 * levelFromRule; the app reads that level from workspace_context.
 *
 * The permission sets follow the system role templates in the migrations (team member,
 * supervisor, department manager, general manager), plus assistant.copilot, which
 * 20261204222023_p8a_assistant grants to every template holding reports.view.
 */

const TEAM_MEMBER = [
  "assistant.ask",
  "checklists.complete",
  "handovers.write",
  "incidents.report",
  "maintenance.report",
  "rota.view",
];

const SUPERVISOR = [
  ...TEAM_MEMBER,
  "assistant.copilot",
  "reports.view",
  "staff.view",
  "people.view",
  "training.assign",
  "tasks.manage",
  "incidents.manage",
  "actions.manage",
  "actions.resolve",
  "briefings.publish",
  "handovers.acknowledge",
];

const DEPARTMENT_MANAGER = [
  ...SUPERVISOR,
  "checklists.manage",
  "staff.manage",
  "rota.manage",
  "sops.edit",
  "sops.approve",
];

const GENERAL_MANAGER = [
  ...DEPARTMENT_MANAGER,
  "departments.access_all",
  "people.manage",
  "maintenance.manage",
];

const NO_DEPARTMENT: AssignmentRow[] = [{ department_id: null }];
const KITCHEN: AssignmentRow[] = [{ department_id: DEPT_KITCHEN }];

/** A person at the first property with every module on; only the level inputs vary. */
function personWith(permissions: readonly string[], assignments: AssignmentRow[]): ToolScope {
  const perms = new Set(permissions);
  return {
    ...PERSONAS.owner,
    ...deriveDepartmentScope(perms, assignments, levelFromRule(perms, assignments)),
    permissions: perms,
    assignedLocationIds: new Set([LOC_1]),
    locationId: LOC_1,
  };
}

const offered = (scope: ToolScope) =>
  permittedTools(copilotRegistry(), scope, 1)
    .map((t) => t.name)
    .sort();

describe("A slipped permission never promotes someone to management (R1)", () => {
  it("a team member with no department and a slipped reports.view is not management", () => {
    const scope = personWith([...TEAM_MEMBER, "reports.view"], NO_DEPARTMENT);
    expect(scope.workspaceLevel).toBe("staff");
    expect(offered(scope)).not.toContain("labour_summary");
    expect(offered(scope)).not.toContain("certificates_expiring");
    expect(offered(scope)).not.toContain("food_safety_today");
  });

  it("…nor with reports.view and the Copilot key both slipped", () => {
    const scope = personWith(
      [...TEAM_MEMBER, "reports.view", "assistant.copilot", "staff.view"],
      NO_DEPARTMENT,
    );
    expect(scope.workspaceLevel).toBe("staff");
    expect(offered(scope)).toEqual(["checklists_today", "incidents_open", "maintenance_open_jobs"]);
  });

  it("a slipped manage permission alone (no reports.view) leaves a team member as staff", () => {
    for (const key of ["rota.manage", "staff.manage", "tasks.manage", "handovers.acknowledge"]) {
      const scope = personWith([...TEAM_MEMBER, key], NO_DEPARTMENT);
      expect(scope.workspaceLevel, key).toBe("staff");
      expect(offered(scope), key).not.toContain("labour_summary");
    }
  });

  it("supervisor-grade keys with reports.view give at most department level", () => {
    const scope = personWith([...TEAM_MEMBER, "reports.view", "briefings.publish"], NO_DEPARTMENT);
    expect(scope.workspaceLevel).toBe("department");
    expect(offered(scope)).not.toContain("labour_summary");
  });

  it("a staff-level person holding the tools' own permissions is refused before any read", async () => {
    const scope = personWith(
      [...TEAM_MEMBER, "reports.view", "assistant.copilot", "staff.view"],
      NO_DEPARTMENT,
    );
    for (const name of ["labour_summary", "certificates_expiring", "action_centre_items"]) {
      const input = name === "labour_summary" ? { from: "2026-12-07", to: "2026-12-08" } : {};
      const { db, calls } = fakeDb(scope);
      const rec = await runToolCall({ scope, db }, copilotRegistry(), name, input, 1, () => "S1");
      expect(rec.result, name).toMatchObject({
        status: "not_permitted",
        reason: "workspace_level",
      });
      expect(calls, name).toHaveLength(0);
    }
  });
});

describe("A supervisor with no department", () => {
  const scope = personWith(SUPERVISOR, NO_DEPARTMENT);

  it("is department level, not management", () => {
    expect(scope.workspaceLevel).toBe("department");
  });

  it("does not get certificates_expiring or labour_summary", () => {
    expect(offered(scope)).not.toContain("certificates_expiring");
    expect(offered(scope)).not.toContain("labour_summary");
  });

  it("keeps the department-level tools", () => {
    expect(offered(scope)).toEqual(
      expect.arrayContaining(["action_centre_items", "approvals_waiting", "food_safety_today"]),
    );
  });
});

describe("A general manager", () => {
  it("with no department at their property is management and gets the management tools", () => {
    const scope = personWith(GENERAL_MANAGER, NO_DEPARTMENT);
    expect(scope.workspaceLevel).toBe("management");
    expect(offered(scope)).toEqual(
      expect.arrayContaining([
        "labour_summary",
        "certificates_expiring",
        "action_centre_items",
        "approvals_waiting",
        "food_safety_today",
      ]),
    );
  });

  it("an owner with access to every property and no assignment is management", () => {
    const scope = personWith([...GENERAL_MANAGER, "locations.access_all", "org.manage"], []);
    expect(scope.workspaceLevel).toBe("management");
    expect(offered(scope)).toContain("labour_summary");
  });
});

describe("A department manager", () => {
  const scope = personWith(DEPARTMENT_MANAGER, KITCHEN);

  it("is department level and manages only their own department", () => {
    expect(scope.workspaceLevel).toBe("department");
    expect(scope.allDepartments).toBe(false);
    expect([...scope.managedDepartmentIds]).toEqual([DEPT_KITCHEN]);
  });

  it("gets the department tools only", () => {
    const names = offered(scope);
    expect(names).toEqual(
      expect.arrayContaining(["action_centre_items", "approvals_waiting", "food_safety_today"]),
    );
    expect(names).not.toContain("labour_summary");
    expect(names).not.toContain("certificates_expiring");
  });

  it("sees only their own department's issue reports", async () => {
    const { db } = fakeDb(scope);
    const rec = await runToolCall(
      { scope, db },
      copilotRegistry(),
      "incidents_open",
      {},
      1,
      () => "S1",
    );
    if (rec.result.status !== "ok") throw new Error("not ok");
    expect(JSON.stringify(rec.result.data)).not.toMatch(/Restaurant|wobbly/);
  });
});
