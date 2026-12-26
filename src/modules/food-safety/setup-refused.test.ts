import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * The database changes nothing when the kitchen's set-up is not the person's: an update touches no
 * rows, everything else is refused. The screen must say so, never "saved".
 */
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", () => ({
  getWorkspace: async () => ({
    organisation: { id: "00000000-0000-4000-8000-000000000001", slug: "acme" },
    user: { id: "00000000-0000-4000-8000-000000000002" },
    permissions: new Set(["food_safety.manage", "food_safety.record", "audits.manage"]),
    enabledModules: new Set(["food_safety", "audits"]),
  }),
  requireModule: () => {},
  requirePermission: () => {},
  can: () => true,
}));

const REFUSED = { code: "42501", message: "refused" };
const db = vi.hoisted(() => ({
  rows: [] as { id: string }[],
  error: null as { code: string; message: string } | null,
  inserted: [] as unknown[],
  updated: [] as unknown[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      let single = false;
      let write = false;
      const query: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve(
            ok({
              data: write && !single ? db.rows : null,
              error: table === "fs_deliveries" ? null : write ? db.error : null,
            }),
          ),
      };
      for (const k of ["select", "eq", "ilike", "order", "limit"]) query[k] = () => query;
      query.update = (row: unknown) => ((write = true), db.updated.push(row), query);
      query.insert = (row: unknown) => ((write = true), db.inserted.push(row), query);
      query.maybeSingle = () => ((single = true), query);
      return query;
    },
    rpc: async () => ({ data: null, error: db.error }),
  }),
}));

const food = await import("./actions");
const suppliers = await import("./suppliers/actions");
const haccp = await import("./haccp/actions");
const audits = await import("@/modules/audits/actions");

const ID = "00000000-0000-4000-8000-000000000003";
function form(fields: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const fridge = { equipmentId: ID, locationId: ID, name: "Fridge", kind: "fridge", maxC: "8" };

describe("changing what belongs to the kitchen", () => {
  beforeEach(() => {
    db.rows = [];
    db.error = null;
    db.inserted = [];
    db.updated = [];
  });

  it.each([
    ["equipment is not renamed", () => food.updateEquipment({}, form(fridge))],
    ["equipment is not removed", () => food.archiveEquipment({}, form(fridge))],
    ["a cleaning task is not removed", () => food.archiveCleaningTask({}, form({ taskId: ID }))],
  ])("says %s when no row changed", async (_, run) => {
    const refused = await run();
    expect(refused.status).toBe("error");
    expect(refused.message).toMatch(/for the kitchen/);
    db.rows = [{ id: ID }];
    expect((await run()).status).toBe("success");
  });

  it.each([
    ["adding equipment", () => food.addEquipment({}, form(fridge))],
    [
      "a cleaning task",
      () => food.addCleaningTask({}, form({ locationId: ID, title: "Hood", frequency: "daily" })),
    ],
    ["a HACCP change", () => haccp.recordChange({}, form({ planId: ID, kind: "dish", note: "" }))],
    [
      "a supplier decision",
      () => suppliers.setSupplierStatus({}, form({ supplierId: ID, status: "approved" })),
    ],
  ])("says whose work it is when %s is refused", async (_, run) => {
    db.error = REFUSED;
    const refused = await run();
    expect(refused.status).toBe("error");
    expect(refused.message).toMatch(/for the kitchen/);
  });

  it("changes the department of equipment only when the form asks", async () => {
    db.rows = [{ id: ID }];
    // A page opened before the field existed, or whose departments did not load.
    await food.updateEquipment({}, form(fridge));
    await food.updateEquipment({}, form({ ...fridge, departmentId: "" }));
    await food.updateEquipment({}, form({ ...fridge, departmentId: ID }));
    await food.addEquipment({}, form({ ...fridge, departmentId: ID }));
    expect(db.updated[0]).not.toHaveProperty("department_id");
    expect(db.updated.slice(1)).toEqual([
      expect.objectContaining({ department_id: null }),
      expect.objectContaining({ department_id: ID }),
    ]);
    expect(db.inserted).toEqual([expect.objectContaining({ department_id: ID })]);
    const bad = await food.updateEquipment({}, form({ ...fridge, departmentId: "x" }));
    expect(bad.status).toBe("error");
    expect(db.updated).toHaveLength(3);
  });

  it.each(["-19", "not a number"])(
    "records a delivery from a page opened before the frozen field went (%s), without that reading",
    async (frozenTemp) => {
      const result = await food.recordDelivery(
        {},
        form({
          locationId: ID,
          supplierId: ID,
          chilledTemp: "4",
          frozenTemp,
          packagingOk: "yes",
          datesOk: "yes",
          outcome: "accepted",
        }),
      );
      expect(result.status).toBe("success");
      expect(result.warning).toMatch(/frozen temperature was not saved/i);
      expect(db.inserted).toEqual([expect.objectContaining({ chilled_temp_c: 4 })]);
      expect(db.inserted[0]).not.toHaveProperty("frozen_temp_c");
    },
  );

  it("records a delivery with a new supplier's name when the list is not theirs to change", async () => {
    db.error = REFUSED;
    const result = await food.recordDelivery(
      {},
      form({
        locationId: ID,
        supplierName: "New Co",
        packagingOk: "yes",
        datesOk: "yes",
        outcome: "accepted",
      }),
    );
    expect(result.status).toBe("success");
    expect(db.inserted).toEqual([
      expect.objectContaining({ supplier_name: "New Co", supplier_id: null }),
    ]);
  });

  it.each([
    [
      "closing an action",
      () => audits.setActionStatus({}, form({ actionId: ID, status: "done", note: "Fixed it" })),
    ],
    [
      "passing on an action",
      () => audits.manageAction({}, form({ actionId: ID, assignedTo: ID, dueOn: "2026-12-30" })),
    ],
    ["cancelling an audit", () => audits.cancelAudit({}, form({ runId: ID }))],
    ["approving an audit", () => audits.approveAudit({}, form({ runId: ID }))],
    [
      "archiving a template",
      () => audits.setTemplateArchived({}, form({ templateId: ID, archived: "1" })),
    ],
  ])("explains a refusal when %s", async (_, run) => {
    db.error = REFUSED;
    const refused = await run();
    expect(refused.status).toBe("error");
    expect(refused.message).toMatch(/run the whole property/);
  });
});
