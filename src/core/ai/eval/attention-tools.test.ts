import { describe, expect, it, vi } from "vitest";
import snapshot from "./fixtures-action-centre-items.json";
import { READINESS_TOOLS } from "../tools/attention";
import { copilotRegistry } from "../tools/operational";
import { permittedTools, runToolCall } from "../tools/policy";
import { createRegistry, type AnyTool, type ToolScope } from "../tools/registry";
import { LOC_1, LOC_2, ORG_A, PERSONAS, fakeDb } from "./harness";

vi.mock("server-only", () => ({}));

/**
 * AI readiness sweep (plan 2026-12-10, Task 1): one "needs attention" tool per module, read
 * from the Action Centre and filtered to that module's kinds. The Action Centre has already
 * applied each kind's module, permission and property rules; the tool adds the module check,
 * the property filter and the same masking as action_centre_items.
 */

const registry = createRegistry(READINESS_TOOLS as unknown as AnyTool[]);

const MODULES = [
  "allergens",
  "audits",
  "briefings",
  "events",
  "handovers",
  "stock",
  "sop_library",
  "time_attendance",
] as const;

const manager: ToolScope = {
  ...PERSONAS.owner,
  enabledModules: new Set([...PERSONAS.owner.enabledModules, ...MODULES]),
};

const row = (
  kind: string,
  severity: number,
  title: string,
  location_id: string | null,
  ref_id: string,
  due_at: string | null = null,
) => ({
  kind,
  severity,
  title,
  detail: `${title} detail`,
  due_at,
  link: `/x/${ref_id}`,
  ref_id,
  location_id,
  snoozed_until: null as string | null,
});

const ROWS = [
  row("stock_low", 2, "Main Kitchen: 3 items low", LOC_1, "s1", "2026-12-08T09:00:00Z"),
  row("stocktake_approval", 3, "Oakmere Bar", LOC_2, "s2"),
  row("stock_low", 1, "Business-wide item", null, "s3"),
  row("audit_due", 2, "Monthly kitchen audit", LOC_1, "a1"),
  row("clock_in_missing", 1, "Tommy Reid", LOC_1, "t1", "2026-12-08T08:00:00Z"),
  row("timesheets_to_approve", 3, "Priya Shah", LOC_1, "t2"),
  row("allergen_review", 1, "Chicken Caesar", null, "al1"),
  row("checklist_overdue", 1, "Walk-in fridge check", LOC_1, "c1"),
  { ...row("stock_low", 2, "Snoozed item", LOC_1, "s4"), snoozed_until: "2099-01-01T00:00:00Z" },
];

function dbWith(scope: ToolScope, rows = ROWS) {
  const { db, calls } = fakeDb(scope);
  // Plain types: binding the client's own overload of 500 functions is too deep for the type checker.
  const base = (db.rpc as unknown as (name: string, args: unknown) => unknown).bind(db);
  const rpc = async (name: string, args: Record<string, unknown>) => {
    if (name !== "action_centre") return base(name, args);
    calls.push({ kind: "rpc", name, args });
    return { data: rows, error: null };
  };
  return { db: { ...db, rpc } as unknown as typeof db, calls };
}

async function run(scope: ToolScope, tool: string, input: Record<string, unknown> = {}) {
  const { db, calls } = dbWith(scope);
  const rec = await runToolCall({ scope, db }, registry, tool, input, 1, () => "S1");
  return { rec, calls };
}

type Item = { kind: string; title: string | null; detail: string | null; masked: boolean };

describe("Needs-attention tools", () => {
  it("offers the eight tools, each with the module, copilot permission and department level", () => {
    expect(READINESS_TOOLS.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "allergens_attention",
        "audits_attention",
        "briefings_attention",
        "events_attention",
        "handovers_attention",
        "stock_attention",
        "sops_attention",
        "time_attention",
      ]),
    );
    for (const t of READINESS_TOOLS.filter((x) => x.name.endsWith("_attention"))) {
      expect(t.permission).toBe("assistant.copilot");
      expect(t.minLevel).toBe("department");
      expect(t.access).toBe("read");
      expect(t.modules).toHaveLength(1);
    }
  });

  it("stock_attention keeps only stock kinds, leaves snoozed items out, and counts urgent ones", async () => {
    const { rec } = await run(manager, "stock_attention");
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const items = rec.result.data.items as Item[];
    expect(items.map((i) => i.kind).sort()).toEqual([
      "stock_low",
      "stock_low",
      "stocktake_approval",
    ]);
    expect(rec.result.data.open_items).toBe(3);
    expect(rec.result.data.urgent_items).toBe(1);
  });

  it("with a property given, drops other properties' items and keeps business-wide ones", async () => {
    const { rec } = await run(manager, "stock_attention", { locationId: LOC_1 });
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const titles = (rec.result.data.items as Item[]).map((i) => i.title).sort();
    expect(titles).toEqual(["Business-wide item", "Main Kitchen: 3 items low"]);
  });

  it("time_attention passes on no names: title and detail are null and masked is true", async () => {
    const { rec } = await run(manager, "time_attention");
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const items = rec.result.data.items as Item[];
    expect(items).toHaveLength(2);
    for (const i of items) {
      expect(i).toMatchObject({ title: null, detail: null, masked: true });
    }
    expect(JSON.stringify(rec.result)).not.toMatch(/Tommy|Priya/);
  });

  it("refuses a person whose business has the module off, before reading anything", async () => {
    const noStock: ToolScope = {
      ...manager,
      enabledModules: new Set([...manager.enabledModules].filter((m) => m !== "stock")),
    };
    const { rec, calls } = await run(noStock, "stock_attention");
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "module_off" });
    expect(calls).toHaveLength(0);
  });

  it("is never offered to a staff-level person", () => {
    const staff: ToolScope = {
      ...PERSONAS.staff,
      permissions: new Set([...PERSONAS.staff.permissions, "assistant.copilot"]),
      enabledModules: new Set([...PERSONAS.staff.enabledModules, ...MODULES]),
    };
    const offered = permittedTools(registry, staff, 1).map((t) => t.name);
    expect(offered.filter((n) => n.endsWith("_attention"))).toEqual([]);
  });

  it("another business's Action Centre is refused by the database, not shown", async () => {
    const other: ToolScope = { ...manager, organisationId: "ffffffff-0000-4000-8000-00000000000f" };
    const { db } = fakeDb(manager);
    const rec = await runToolCall(
      { scope: other, db },
      registry,
      "stock_attention",
      {},
      1,
      () => "S1",
    );
    expect(rec.result.status).not.toBe("ok");
    expect(ORG_A).not.toBe(other.organisationId);
  });
});

describe("action_centre_items after the refactor", () => {
  it("returns exactly what it returned before", async () => {
    const reg = copilotRegistry();
    for (const [k, p] of Object.entries({ owner: PERSONAS.owner, dept: PERSONAS.deptManager })) {
      for (const input of [{}, { locationId: [...p.assignedLocationIds][0] }]) {
        const { db } = fakeDb(p);
        const rec = await runToolCall(
          { scope: p, db },
          reg,
          "action_centre_items",
          input,
          1,
          () => "S1",
        );
        expect(rec.result, `${k}:${JSON.stringify(input)}`).toEqual(
          (snapshot as Record<string, unknown>)[`${k}:${JSON.stringify(input)}`],
        );
      }
    }
  });
});

const hotelManager: ToolScope = {
  ...manager,
  enabledModules: new Set([...manager.enabledModules, "housekeeping", "pms"]),
  permissions: new Set([...manager.permissions, "housekeeping.view", "pms.view"]),
};

type HkProperty = {
  property: string;
  rooms: number;
  by_cleanliness: Record<string, number>;
  occupied: number;
  out_of_order: number;
  priority_rooms: string[];
};

describe("what comes from a company's accounting software", () => {
  it("is never passed on, and not counted either", async () => {
    const { db } = dbWith(manager, [
      row("accounts_sign_in", 1, "Sign in to Xero again for Oakmere Ltd", null, "x1"),
      row("bill_in_accounts", 2, "3 bills need you in Xero", LOC_1, "x2"),
      row("checklist_overdue", 1, "Walk-in fridge check", LOC_1, "c1"),
    ]);
    const rec = await runToolCall(
      { scope: manager, db },
      copilotRegistry(),
      "action_centre_items",
      {},
      1,
      () => "S1",
    );
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    expect(rec.result.data).toMatchObject({ open_items: 1, urgent_items: 1 });
    expect(JSON.stringify(rec.result)).not.toMatch(/xero|accounts_sign_in|bill_in_accounts/i);
  });
});

describe("housekeeping_rooms", () => {
  it("counts rooms per property, by cleanliness, with occupied, out of order and priority rooms", async () => {
    const { rec } = await run(hotelManager, "housekeeping_rooms");
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const props = rec.result.data.properties as HkProperty[];
    const brasserie = props.find((p) => p.property === "Oakmere Brasserie")!;
    expect(brasserie).toEqual({
      property: "Oakmere Brasserie",
      rooms: 4,
      by_cleanliness: { dirty: 1, in_progress: 1, clean: 1, inspected: 1 },
      occupied: 2,
      out_of_order: 1,
      priority_rooms: ["101", "103"],
    });
    for (const p of props) {
      const sum = Object.values(p.by_cleanliness).reduce((a, b) => a + b, 0);
      expect(sum).toBe(p.rooms);
    }
    expect(props.find((p) => p.property === "Oakmere Bar")?.rooms).toBe(1);
  });

  it("never passes on who a room is assigned to or a room note", async () => {
    const { rec } = await run(hotelManager, "housekeeping_rooms");
    expect(rec.result.status).toBe("ok");
    const json = JSON.stringify(rec.result);
    expect(json).not.toMatch(/secret-assignee-id|Secret note/);
  });

  it("reads only the given property", async () => {
    const { rec, calls } = await run(hotelManager, "housekeeping_rooms", { locationId: LOC_2 });
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    expect((rec.result.data.properties as HkProperty[]).map((p) => p.property)).toEqual([
      "Oakmere Bar",
    ]);
    expect(calls.filter((c) => c.name === "hk_board")).toHaveLength(1);
  });
});

describe("hotel_figures", () => {
  it("gives today's and tomorrow's counts per property and marks figures older than 24 hours stale", async () => {
    const { rec } = await run(hotelManager, "hotel_figures", { locationId: LOC_1 });
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const rows = rec.result.data.properties as Record<string, unknown>[];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      property: "Oakmere Brasserie",
      day: "08/12/2026",
      arrivals_rooms: 12,
      inhouse_rooms: 40,
      inhouse_guests: 70,
      synced: true,
      stale: false,
    });
    expect(rows[1]).toMatchObject({
      day: "09/12/2026",
      arrivals_rooms: 8,
      synced: true,
      stale: true,
    });
  });

  it("says a property has no figures rather than inventing them", async () => {
    const { rec } = await run(hotelManager, "hotel_figures", { locationId: LOC_2 });
    if (rec.result.status !== "ok") throw new Error(JSON.stringify(rec.result));
    const rows = rec.result.data.properties as Record<string, unknown>[];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ property: "Oakmere Bar", synced: false, arrivals_rooms: null });
  });
});

describe("housekeeping_rooms and hotel_figures refusals", () => {
  it.each([
    ["housekeeping_rooms", "housekeeping"],
    ["hotel_figures", "pms"],
  ])("%s is refused with module_off when %s is off", async (tool, module) => {
    const scope: ToolScope = {
      ...hotelManager,
      enabledModules: new Set([...hotelManager.enabledModules].filter((m) => m !== module)),
    };
    const { rec, calls } = await run(scope, tool);
    expect(rec.result).toMatchObject({ status: "not_permitted", reason: "module_off" });
    expect(calls).toHaveLength(0);
  });
});
