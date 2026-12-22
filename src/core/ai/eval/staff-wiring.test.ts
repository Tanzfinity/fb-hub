import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  deriveDepartmentScope,
  LEAD_PERMISSIONS,
  MANAGEMENT_PERMISSIONS,
  REPORTS_PERMISSION,
  type AssignmentRow,
} from "../scope";
import { assistantRegistry } from "../tools/assistant-registry";
import { OPERATIONAL_TOOLS } from "../tools/operational";
import { permittedTools, runToolCall } from "../tools/policy";
import type { ToolScope } from "../tools/registry";
import { STAFF_TOOLS } from "../tools/staff";
import { DEPT_KITCHEN, LOC_1, PERSONAS, fakeDb } from "./harness";
import { levelFromRule } from "./level-rule";

/**
 * The staff tools wired into the assistant (stream U, 10/12/2026): a staff-level person is
 * offered exactly the four staff tools and no management tool, whatever keys slipped onto
 * their role; managers keep the operational tools and also get the staff tools. The level is
 * the single SQL rule's (private.workspace_level, through its test mirror levelFromRule), never
 * set by hand.
 */

const TEAM_MEMBER = [
  "assistant.ask",
  "checklists.complete",
  "handovers.write",
  "incidents.report",
  "maintenance.report",
  "rota.view",
];
const GENERAL_MANAGER = [
  ...TEAM_MEMBER,
  "assistant.copilot",
  "reports.view",
  "staff.view",
  "people.view",
  "tasks.manage",
  "incidents.manage",
  "actions.manage",
  "actions.resolve",
  "briefings.publish",
  "handovers.acknowledge",
  "checklists.manage",
  "staff.manage",
  "rota.manage",
  "departments.access_all",
  "people.manage",
  "maintenance.manage",
];
const STAFF_NAMES = ["my_requests", "my_shifts", "my_tasks", "procedures_for_me"];
const MANAGEMENT_NAMES = OPERATIONAL_TOOLS.filter((t) => t.minLevel !== "staff").map((t) => t.name);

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
  permittedTools(assistantRegistry(scope.workspaceLevel), scope, 1)
    .map((t) => t.name)
    .sort();

describe("Staff-level people get exactly the staff tools", () => {
  it("a team member in the kitchen is offered the four staff tools and nothing else", () => {
    const scope = personWith(TEAM_MEMBER, [{ department_id: DEPT_KITCHEN }]);
    expect(scope.workspaceLevel).toBe("staff");
    expect(offered(scope)).toEqual(STAFF_NAMES);
  });

  it("…still exactly these with management keys slipped onto their role", () => {
    const scope = personWith(
      [...TEAM_MEMBER, "reports.view", "assistant.copilot", "staff.view"],
      [{ department_id: null }],
    );
    expect(scope.workspaceLevel).toBe("staff");
    expect(offered(scope)).toEqual(STAFF_NAMES);
    for (const name of MANAGEMENT_NAMES) expect(offered(scope)).not.toContain(name);
  });

  it("a management tool asked for by name is refused before any read", async () => {
    const scope = personWith(TEAM_MEMBER, [{ department_id: DEPT_KITCHEN }]);
    for (const name of [...MANAGEMENT_NAMES, "checklists_today", "incidents_open"]) {
      const { db, calls } = fakeDb(scope);
      const rec = await runToolCall(
        { scope, db },
        assistantRegistry(scope.workspaceLevel),
        name,
        {},
        1,
        () => "S1",
      );
      expect(rec.result, name).toMatchObject({ status: "not_permitted" });
      expect(calls, name).toHaveLength(0);
    }
  });

  it("each staff tool still needs its module and permission", () => {
    const scope = personWith(["rota.view"], [{ department_id: DEPT_KITCHEN }]);
    expect(offered(scope)).toEqual(["my_shifts"]);
    const noRota = { ...scope, enabledModules: new Set(["tasks", "sop_library"]) };
    expect(offered(noRota)).toEqual([]);
  });
});

describe("Managers keep their tools and gain the staff ones", () => {
  it("a general manager is offered every operational tool their keys allow plus the staff tools", () => {
    const scope = personWith(GENERAL_MANAGER, [{ department_id: null }]);
    expect(scope.workspaceLevel).toBe("management");
    const names = offered(scope);
    for (const n of STAFF_NAMES) expect(names).toContain(n);
    expect(names).toContain("action_centre_items");
    expect(names).toContain("labour_summary");
  });

  it("every staff-level registry tool is a staff tool, read-only, never HR, pay or health", () => {
    const reg = assistantRegistry("staff");
    expect(reg.all.map((t) => t.name).sort()).toEqual(STAFF_NAMES);
    for (const t of reg.all) {
      expect(t.minLevel).toBe("staff");
      expect(t.access).toBe("read");
      expect(["operational", "personal"]).toContain(t.sensitivity);
    }
  });
});

describe("The database's tool list names the staff tools (migration 20261210400000)", () => {
  it("each staff tool is registered with the code's sensitivity, access, permission and level", () => {
    // The staff tools' migration, then tools added by later features.
    const sql = [
      "20261210400000_ai_core_staff_tools.sql",
      "20261213001300_fs_haccp_attention.sql",
      "20261213001500_ai_readiness_tools.sql",
      "20261213003900_reg_ai_analysis.sql",
    ]
      .map((f) => readFileSync(join(process.cwd(), "supabase/migrations", f), "utf8"))
      .join("\n");
    const rows = new Map(
      [
        ...sql.matchAll(
          /\('([a-z_]+)', '(operational|personal)', '(read|write)', '([a-z_.]+)', '(staff|department|management)'\)/g,
        ),
      ].map((m) => [m[1], `${m[2]}:${m[3]}:${m[4]}:${m[5]}`]),
    );
    for (const t of [...STAFF_TOOLS, ...OPERATIONAL_TOOLS]) {
      expect(rows.get(t.name), t.name).toBe(
        `${t.sensitivity}:${t.access}:${t.permission}:${t.minLevel}`,
      );
    }
    expect(rows.size).toBe(STAFF_TOOLS.length + OPERATIONAL_TOOLS.length);
  });
});

describe("The database checks modules and level like the code (migration 20261210400100)", () => {
  const sql = [
    "20261210400100_ai_core_tool_level_modules.sql",
    "20261213001300_fs_haccp_attention.sql",
    "20261213001500_ai_readiness_tools.sql",
    "20261213003900_reg_ai_analysis.sql",
  ]
    .map((f) => readFileSync(join(process.cwd(), "supabase/migrations", f), "utf8"))
    .join("\n");
  const list = (s: string) => [...s.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);

  it("each tool's modules in the database match the registry", () => {
    const rows = new Map(
      [...sql.matchAll(/\('([a-z_]+)', array\[([^\]]*)\]/g)].map((m) => [m[1], list(m[2])]),
    );
    for (const t of [...STAFF_TOOLS, ...OPERATIONAL_TOOLS]) {
      expect(rows.get(t.name), t.name).toEqual([...t.modules]);
    }
    expect(rows.size).toBe(STAFF_TOOLS.length + OPERATIONAL_TOOLS.length);
  });

  it("the audit's level is the single rule (20261210600200), with the code's key lists", () => {
    const rule = readFileSync(
      join(process.cwd(), "supabase/migrations/20261210600200_workspace_level_rule.sql"),
      "utf8",
    );
    const fn = (name: string) => {
      const body = rule.split(`create or replace function private.${name}()`)[1];
      return list(body.slice(body.indexOf("array["), body.indexOf("]::text[]")));
    };
    expect(fn("workspace_management_permissions")).toEqual([...MANAGEMENT_PERMISSIONS]);
    expect(fn("workspace_supervisor_permissions")).toEqual([...LEAD_PERMISSIONS]);
    expect(rule).toContain(`'${REPORTS_PERMISSION}' = any(k) as reports`);
    expect(rule).toContain("array_position(v_levels, private.workspace_level(p_organisation_id))");
    expect(rule).toContain("drop function private.ai_caller_level(uuid);");
  });
});
