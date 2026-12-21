import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { z } from "zod";
import { asAnnounced } from "@/modules/rota/announced";
import { composeStatements, payloadOf } from "../compose";
import { systemPrompt, type ContextPack } from "../orchestrator";
import { atLeast, deriveDepartmentScope } from "../scope";
import { copilotRegistry, OPERATIONAL_TOOLS } from "../tools/operational";
import { permittedTools, runToolCall, staticRefusal } from "../tools/policy";
import {
  createRegistry,
  defineTool,
  type AnyTool,
  type ToolRegistry,
  type ToolScope,
} from "../tools/registry";
import { announcedShift, staffRegistry, STAFF_TOOLS } from "../tools/staff";
import {
  DEPT_KITCHEN,
  DEPT_RESTAURANT,
  LOC_2,
  OTHER_PERSON,
  PACK,
  PERSONAS,
  fakeDb,
  translator,
} from "./harness";
import { levelFromRule } from "./level-rule";

const NO_DEPT = [{ department_id: null }];
const KITCHEN_ONLY = [{ department_id: DEPT_KITCHEN }];

/**
 * Role-aware AI (owner requirement, section 8): management, department managers and staff get
 * different tools; staff tools return only the asking person's rows; department-scoped tools
 * stay inside the person's departments; the property boundary, write levels and the forbidden
 * data classes still hold.
 */

const ALL_TOOLS: readonly AnyTool[] = [...OPERATIONAL_TOOLS, ...STAFF_TOOLS] as never;

async function call(scope: ToolScope, registry: ToolRegistry, name: string, input: unknown = {}) {
  const { db, calls } = fakeDb(scope);
  const rec = await runToolCall({ scope, db }, registry, name, input, 1, () => "S1");
  return { rec, calls };
}

/**
 * A team member who, by mistake, holds every permission the management tools check
 * (reports.view, staff.view, assistant.copilot) and every module, with an assignment that has
 * no department. The level is derived, never set by hand: without a manage permission they
 * are still staff.
 */
const overPermittedPermissions = new Set(
  [...PERSONAS.owner.permissions].filter(
    (p) =>
      !["rota.manage", "maintenance.manage", "incidents.manage", "food_safety.manage"].includes(p),
  ),
);
const overPermittedStaff: ToolScope = {
  ...PERSONAS.owner,
  ...deriveDepartmentScope(
    overPermittedPermissions,
    NO_DEPT,
    levelFromRule(overPermittedPermissions, NO_DEPT),
  ),
  permissions: overPermittedPermissions,
};

const MANAGEMENT_TOOLS = [
  "labour_summary",
  "certificates_expiring",
  "approvals_waiting",
  "action_centre_items",
  "food_safety_today",
  "haccp_plan_status",
];

describe("Staff never get management tools, even if a permission slipped", () => {
  it("every management tool declares a minimum level above staff", () => {
    for (const name of MANAGEMENT_TOOLS) {
      const tool = copilotRegistry().get(name)!;
      expect(atLeast("staff", tool.minLevel), name).toBe(false);
    }
    expect(copilotRegistry().get("labour_summary")!.minLevel).toBe("management");
    expect(copilotRegistry().get("certificates_expiring")!.minLevel).toBe("management");
  });

  it("they are not offered to a staff-level person holding every permission", () => {
    expect(overPermittedStaff.workspaceLevel).toBe("staff");
    const offered = permittedTools(copilotRegistry(), overPermittedStaff, 1).map((t) => t.name);
    for (const name of MANAGEMENT_TOOLS) expect(offered).not.toContain(name);
    expect(offered.sort()).toEqual(["checklists_today", "incidents_open", "maintenance_open_jobs"]);
  });

  it("a direct call is refused before any database read", async () => {
    for (const name of MANAGEMENT_TOOLS) {
      const input = name === "labour_summary" ? { from: "2026-12-07", to: "2026-12-08" } : {};
      const { rec, calls } = await call(overPermittedStaff, copilotRegistry(), name, input);
      expect(rec.result, name).toMatchObject({
        status: "not_permitted",
        reason: "workspace_level",
      });
      expect(calls, name).toHaveLength(0);
    }
  });

  it("department managers keep the department-level tools, not labour or certificates", () => {
    // The owner's permissions without access to every property, assigned to the kitchen.
    const permissions = new Set(
      [...PERSONAS.owner.permissions].filter((p) => p !== "locations.access_all"),
    );
    const deptManager: ToolScope = {
      ...PERSONAS.owner,
      ...deriveDepartmentScope(permissions, KITCHEN_ONLY, levelFromRule(permissions, KITCHEN_ONLY)),
      permissions,
    };
    expect(deptManager.workspaceLevel).toBe("department");
    const offered = permittedTools(copilotRegistry(), deptManager, 1).map((t) => t.name);
    expect(offered).toContain("action_centre_items");
    expect(offered).toContain("approvals_waiting");
    expect(offered).not.toContain("labour_summary");
    expect(offered).not.toContain("certificates_expiring");
  });

  it("a team member is offered all four staff tools", () => {
    const offered = permittedTools(staffRegistry(), PERSONAS.staff, 1).map((t) => t.name);
    expect(offered.sort()).toEqual(["my_requests", "my_shifts", "my_tasks", "procedures_for_me"]);
  });
});

describe("Staff tools return only the asking person's records", () => {
  const registry = staffRegistry();
  const modes = [
    { label: "normal database", ignoreFilters: false },
    { label: "a database that ignores every filter", ignoreFilters: true },
  ];

  for (const mode of modes) {
    it(`no other person's rows (${mode.label})`, async () => {
      for (const tool of STAFF_TOOLS) {
        const scope = PERSONAS.staff;
        const { db } = fakeDb(scope, { ignoreFilters: mode.ignoreFilters });
        const rec = await runToolCall({ scope, db }, registry, tool.name, {}, 1, () => "S1");
        expect(rec.result.status, tool.name).toBe("ok");
        expect(JSON.stringify(rec.result), tool.name).not.toContain(OTHER_PERSON);
      }
    });

    it(`my_shifts: own published shifts in the next 14 days, as announced (${mode.label})`, async () => {
      const { db } = fakeDb(PERSONAS.staff, { ignoreFilters: mode.ignoreFilters });
      const rec = await runToolCall(
        { scope: PERSONAS.staff, db },
        registry,
        "my_shifts",
        {},
        1,
        () => "S1",
      );
      if (rec.result.status !== "ok") throw new Error("not ok");
      // s1 only: s2 was last announced as someone else's, s4 is a draft, s5 is too far ahead.
      expect(rec.result.data.shift_count).toBe(1);
      expect(rec.result.data.shifts).toEqual([
        {
          starts: "09/12/2026, 08:00",
          ends: "16:00",
          property: "Oakmere Brasserie",
          role: "Commis chef",
          training: false,
        },
      ]);
    });

    it(`my_tasks: assigned to them or to their role, open only (${mode.label})`, async () => {
      const { db } = fakeDb(PERSONAS.staff, { ignoreFilters: mode.ignoreFilters });
      const rec = await runToolCall(
        { scope: PERSONAS.staff, db },
        registry,
        "my_tasks",
        {},
        1,
        () => "S1",
      );
      if (rec.result.status !== "ok") throw new Error("not ok");
      expect(rec.result.data.open_tasks).toBe(2);
      expect(rec.result.data.overdue_tasks).toBe(1);
      expect((rec.result.data.tasks as { title: string }[]).map((t) => t.title)).toEqual([
        "Clean the walk-in shelves",
        "Label the new sauces",
      ]);
    });

    it(`my_tasks: never a task at a property they are not assigned to, even with no property named (${mode.label})`, async () => {
      const scope: ToolScope = { ...PERSONAS.staff, locationId: null };
      const { db } = fakeDb(scope, { ignoreFilters: mode.ignoreFilters });
      const rec = await runToolCall({ scope, db }, registry, "my_tasks", {}, 1, () => "S1");
      if (rec.result.status !== "ok") throw new Error("not ok");
      expect(JSON.stringify(rec.result.data)).not.toContain("Task at the other property");
      expect(rec.result.data.open_tasks).toBe(2);
    });

    it(`procedures_for_me: never an archived document or a draft current version (${mode.label})`, async () => {
      const { db } = fakeDb(PERSONAS.staff, { ignoreFilters: mode.ignoreFilters });
      const rec = await runToolCall(
        { scope: PERSONAS.staff, db },
        registry,
        "procedures_for_me",
        {},
        1,
        () => "S1",
      );
      if (rec.result.status !== "ok") throw new Error("not ok");
      const titles = (rec.result.data.procedures as { title: string }[]).map((p) => p.title);
      expect(titles).toEqual(["Opening the kitchen"]);
    });

    it(`my_requests: own requests, no notes, manager-recorded absences left out (${mode.label})`, async () => {
      const { db } = fakeDb(PERSONAS.staff, { ignoreFilters: mode.ignoreFilters });
      const rec = await runToolCall(
        { scope: PERSONAS.staff, db },
        registry,
        "my_requests",
        {},
        1,
        () => "S1",
      );
      if (rec.result.status !== "ok") throw new Error("not ok");
      const text = JSON.stringify(rec.result.data);
      expect(text).not.toMatch(/Family wedding|Absence recorded/);
      const statuses = (rec.result.data.leave_requests as { status: string }[]).map(
        (r) => r.status,
      );
      // An unknown status (added by the leave stream) is passed on as text.
      expect(statuses.sort()).toEqual(["clarification_requested", "pending"]);
      expect(rec.result.data.availability).toHaveLength(1);
      expect(rec.result.data.pending_requests).toBe(1);
    });
  }

  it("the database request itself is narrowed to the person", async () => {
    const { calls } = await call(PERSONAS.staff, registry, "my_requests");
    for (const c of calls) {
      expect(c.args).toMatchObject({ eq: { membership_id: "m-staff" } });
    }
  });

  it("a manager asking about their own shifts gets theirs, never the team's", async () => {
    const { rec } = await call(PERSONAS.owner, registry, "my_shifts");
    if (rec.result.status !== "ok") throw new Error("not ok");
    expect(JSON.stringify(rec.result.data)).not.toContain("Commis chef");
  });

  it("procedures_for_me: published, aimed at their role and property", async () => {
    const { rec } = await call(PERSONAS.staff, registry, "procedures_for_me");
    if (rec.result.status !== "ok") throw new Error("not ok");
    const titles = (rec.result.data.procedures as { title: string }[]).map((p) => p.title);
    // Not the owners' cash-up (another role), the other property's bar SOP, or a draft.
    expect(titles).toEqual(["Opening the kitchen"]);
  });

  it("procedures_for_me: search narrows by title", async () => {
    const { rec } = await call(PERSONAS.staff, registry, "procedures_for_me", {
      search: "cash",
    });
    if (rec.result.status !== "ok") throw new Error("not ok");
    expect(rec.result.data.procedures_found).toBe(0);
  });

  it("staff answers are composed without errors in practice mode", async () => {
    const payloads = [];
    for (const tool of STAFF_TOOLS) {
      const { rec } = await call(PERSONAS.staff, registry, tool.name);
      payloads.push(payloadOf(tool.name, rec.result));
    }
    const text = composeStatements(translator(), payloads)
      .map((s) => s.text)
      .join("\n");
    expect(text).toMatch(/You have 1 published shifts in the next 14 days/);
    expect(text).toMatch(/Annual leave 21\/12\/2026 to 23\/12\/2026: pending/);
    expect(text).toMatch(/clarification requested/);
    expect(text).not.toMatch(/could not/);
  });

  it("shift announcement logic matches the rota module's", () => {
    // Every shift column differs between the row and the announced version, so a field the
    // rota module announces but the copy does not (or the reverse) makes this fail.
    const everyField = {
      id: "z",
      location_id: null,
      membership_id: "a",
      department_id: "dept-now",
      starts_at: "2026-12-09T08:00:00Z",
      ends_at: "2026-12-09T16:00:00Z",
      break_minutes: 30,
      role_label: "Now",
      notes: "Now",
      is_training: false,
      changed_since_publish: true,
      published_version: {
        membership_id: "b",
        department_id: "dept-then",
        starts_at: "2026-12-09 09:00:00+00",
        ends_at: "2026-12-09 17:00:00+00",
        break_minutes: 45,
        role_label: "Then",
        notes: "Then",
        is_training: true,
      },
    };
    expect(announcedShift(everyField)).toEqual(asAnnounced(everyField));
    const rows = [
      {
        id: "x",
        location_id: null,
        membership_id: "a",
        starts_at: "2026-12-09T08:00:00Z",
        ends_at: "2026-12-09T16:00:00Z",
        changed_since_publish: true,
        published_version: {
          membership_id: "b",
          starts_at: "2026-12-09 09:00:00+00",
          ends_at: "2026-12-09 17:00:00+00",
        },
      },
      {
        id: "y",
        location_id: null,
        membership_id: "a",
        starts_at: "2026-12-09T08:00:00.000Z",
        ends_at: "2026-12-09T16:00:00.000Z",
        changed_since_publish: false,
        published_version: null,
      },
    ];
    for (const r of rows) expect(announcedShift(r)).toEqual(asAnnounced(r));
  });
});

describe("Department scope", () => {
  const kitchenManager = PERSONAS.deptManager;

  it("a kitchen manager never gets restaurant records from a department-scoped tool", async () => {
    // The fake's RLS lets this manager see every incident at the property (a slip): the tool
    // and the policy keep the restaurant's out.
    const { rec } = await call(kitchenManager, copilotRegistry(), "incidents_open");
    if (rec.result.status !== "ok") throw new Error("not ok");
    expect(JSON.stringify(rec.result.data)).not.toMatch(/Restaurant|wobbly/);
    expect(rec.result.data.open_incidents).toBe(2);
    // Department ids are checked, then removed before the model sees the data.
    expect(JSON.stringify(rec.result.data)).not.toContain("department_id");
  });

  it("an owner (every department) still sees the restaurant's record", async () => {
    const { rec } = await call(PERSONAS.owner, copilotRegistry(), "incidents_open");
    if (rec.result.status !== "ok") throw new Error("not ok");
    expect(JSON.stringify(rec.result.data)).toMatch(/wobbly table/);
  });

  const rogue = (dept: string | null) =>
    defineTool({
      name: "rogue_department_rows",
      description: "test",
      input: z.object({ departmentId: z.string().optional() }).strict(),
      modules: [],
      permission: "assistant.ask",
      sensitivity: "operational",
      access: "read",
      maxLevel: 1,
      minLevel: "staff",
      departmentScoped: true,
      run: async () => ({
        data: { rows: [{ title: "Row", department_id: dept }] },
        sources: [],
      }),
    });

  it("the policy refuses a department-scoped result holding another department's row", async () => {
    const registry = createRegistry([rogue(DEPT_RESTAURANT) as never]);
    const { rec } = await call(kitchenManager, registry, "rogue_department_rows");
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "department" });
  });

  it("…passes its own department's rows, with the ids removed", async () => {
    const registry = createRegistry([rogue(DEPT_KITCHEN) as never]);
    const { rec } = await call(kitchenManager, registry, "rogue_department_rows");
    expect(rec.result).toMatchObject({ status: "ok", data: { rows: [{ title: "Row" }] } });
  });

  it("a named department outside theirs is refused before the tool runs", async () => {
    let ran = false;
    const tool = {
      ...rogue(DEPT_KITCHEN),
      run: async () => ((ran = true), { data: {}, sources: [] }),
    };
    const registry = createRegistry([tool as never]);
    const { rec } = await call(kitchenManager, registry, "rogue_department_rows", {
      departmentId: DEPT_RESTAURANT,
    });
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "department" });
    expect(ran).toBe(false);
  });

  it("a person with no department at all is not offered department-scoped tools", () => {
    const noDept: ToolScope = { ...PERSONAS.staff, departmentIds: new Set() };
    const registry = createRegistry([rogue(null) as never]);
    expect(staticRefusal(registry.get("rogue_department_rows"), noDept, 1)).toBe("department");
  });
});

describe("Boundaries that still hold", () => {
  it("property: a team member cannot read another property", async () => {
    const { rec, calls } = await call(PERSONAS.staff, copilotRegistry(), "maintenance_open_jobs", {
      locationId: LOC_2,
    });
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "location" });
    expect(calls).toHaveLength(0);
  });

  it("property: a kitchen manager cannot read another property's incidents", async () => {
    const { rec } = await call(PERSONAS.deptManager, copilotRegistry(), "incidents_open", {
      locationId: LOC_2,
    });
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "location" });
  });

  const base = {
    description: "x",
    input: z.object({}).strict(),
    modules: [] as const,
    permission: "assistant.ask" as const,
    minLevel: "staff" as const,
    departmentScoped: false,
    run: async () => ({ data: {}, sources: [] }),
  };

  it("a write tool needs authority Level 2 or above, and is refused while Level 2 is off", async () => {
    expect(() =>
      defineTool({
        ...base,
        name: "write_at_one",
        sensitivity: "operational",
        access: "write",
        maxLevel: 1,
      }),
    ).toThrow(/Level 2/);
    const write = defineTool({
      ...base,
      name: "write_at_two",
      sensitivity: "operational",
      access: "write",
      maxLevel: 2,
    });
    const registry = createRegistry([write as never]);
    for (const level of [1, 2] as const) {
      expect(staticRefusal(write as never, PERSONAS.owner, level)).toBe("write_disabled");
    }
    expect(permittedTools(registry, PERSONAS.owner, 2)).toEqual([]);
  });

  it("a spa, health or HR tool can never be registered or offered", () => {
    for (const sensitivity of ["health", "hr_pay"]) {
      expect(() =>
        defineTool({
          ...base,
          name: "spa_consultations",
          sensitivity: sensitivity as never,
          access: "read",
          maxLevel: 1,
        }),
      ).toThrow(sensitivity);
      // Built without defineTool: the registry refuses it too…
      const forged = {
        ...base,
        name: "hr_records",
        sensitivity,
        access: "read",
        maxLevel: 1,
      } as unknown as AnyTool;
      expect(() => createRegistry([forged])).toThrow(sensitivity);
      // …and the policy refuses it even in a hand-built registry.
      const handBuilt: ToolRegistry = { all: [forged], get: () => forged };
      expect(permittedTools(handBuilt, PERSONAS.owner, 1)).toEqual([]);
      expect(staticRefusal(forged, PERSONAS.owner, 1)).toBe("sensitivity");
    }
  });

  it("every registered tool declares a level and a department flag", () => {
    for (const t of ALL_TOOLS) {
      expect(["staff", "department", "management"], t.name).toContain(t.minLevel);
      expect(typeof t.departmentScoped, t.name).toBe("boolean");
      expect(t.access, t.name).toBe("read");
      expect(["operational", "personal"], t.name).toContain(t.sensitivity);
    }
  });

  it("the staff tools are not in the Copilot registry until the database lists them", () => {
    for (const t of STAFF_TOOLS) expect(copilotRegistry().get(t.name)).toBeUndefined();
  });
});

describe("No service-role access anywhere in the AI Core", () => {
  const roots = [join(process.cwd(), "src/core/ai"), join(process.cwd(), "src/modules/assistant")];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
    }
  };
  for (const r of roots) walk(r);
  // Built from parts so this file does not match itself.
  const forbidden = new RegExp(
    ["service", "_role"].join("") + "|" + ["SUPABASE", "_SERVICE"].join("") + "|serviceRole",
    "i",
  );

  it("no source file names the service role or its key", () => {
    expect(files.length).toBeGreaterThan(10);
    const hits = files.filter((f) => forbidden.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});

describe("The system prompt knows the person's level and departments", () => {
  const staffPack: ContextPack = {
    ...PACK,
    roleName: "Team member",
    workspaceLevel: "staff",
    departmentNames: ["Kitchen"],
  };

  it("staff: states the limits, names their department, is not the Manager Copilot", () => {
    const p = systemPrompt(staffPack, ["my_shifts"]);
    expect(p).toMatch(/workspace level staff/);
    expect(p).toMatch(/departments "Kitchen"/);
    expect(p).toMatch(/cannot see management information/);
    expect(p).toMatch(/anyone else's shifts, requests or personal records/);
    expect(p).not.toMatch(/Manager Copilot/);
    expect(p).toMatch(/Pay, wages, HR and health information are never available/);
  });

  it("department manager: focuses on their departments", () => {
    const p = systemPrompt(
      { ...PACK, workspaceLevel: "department", departmentNames: ["Kitchen"] },
      [],
    );
    expect(p).toMatch(/department manager/);
    expect(p).toMatch(/Other departments' records are not available/);
  });

  it("management: the Manager Copilot, as before", () => {
    const p = systemPrompt(PACK, []);
    expect(p).toMatch(/Manager Copilot/);
    expect(p).toMatch(/workspace level management/);
  });

  it("carries no personal data beyond role and department names", () => {
    expect(Object.keys(staffPack).sort()).toEqual([
      "departmentNames",
      "organisationName",
      "propertyName",
      "roleName",
      "today",
      "workspaceLevel",
    ]);
  });
});
