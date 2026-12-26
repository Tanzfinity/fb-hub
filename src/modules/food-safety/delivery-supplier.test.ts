import { describe, expect, it } from "vitest";
import { deliveryCheckRows, withoutFrozen } from "@/modules/reporting/reports/delivery-rows";
import { deliveryTooWarm } from "./constants";
import { deliveryNeedsReason } from "./suppliers/rules";

const t = (key: string, values?: Record<string, string | number>) =>
  values ? `${key}:${JSON.stringify(values)}` : key;

const base = {
  id: "d1",
  location_id: "loc-1",
  supplier_name: "Fresh Fish Ltd",
  items: "Salmon",
  invoice_ref: null,
  chilled_temp_c: 3,
  frozen_temp_c: null,
  packaging_ok: true,
  dates_ok: true,
  outcome: "accepted",
  issue: null,
  recorded_by: null,
  recorded_at: "2026-12-09T09:00:00Z",
  supplier_status_at_delivery: "approved",
  unapproved_reason: null,
};

describe("deliveryNeedsReason", () => {
  const today = "2026-12-10";
  it("asks for a reason for a suspended supplier", () => {
    expect(deliveryNeedsReason("suspended", [], today)).toBe(true);
  });
  it("asks for a reason for a supplier not yet assessed", () => {
    expect(deliveryNeedsReason("not_assessed", [], today)).toBe(true);
  });
  it("does not ask for an approved or conditional supplier with documents in date", () => {
    expect(deliveryNeedsReason("approved", [{ expires_on: "2027-01-01" }], today)).toBe(false);
    expect(deliveryNeedsReason("conditional", [], today)).toBe(false);
  });
  it("asks for an approved supplier with an expired document (not one expiring today)", () => {
    expect(deliveryNeedsReason("approved", [{ expires_on: "2026-12-09" }], today)).toBe(true);
    expect(deliveryNeedsReason("approved", [{ expires_on: "2026-12-10" }], today)).toBe(false);
  });
  it("asks for nothing when no supplier is picked", () => {
    expect(deliveryNeedsReason(null, [], today)).toBe(false);
  });
});

describe("deliveryCheckRows", () => {
  const names = () => "";
  it("marks a delivery from an unapproved supplier red and counts it as a problem", () => {
    const out = deliveryCheckRows(
      [
        base,
        {
          ...base,
          id: "d2",
          supplier_status_at_delivery: "not_assessed",
          unapproved_reason: "Usual supplier closed",
        },
      ],
      t,
      names,
    );
    expect(out.unapproved).toBe(1);
    expect(out.problemCount).toBe(1);
    expect(out.rows[0].bad).toBeUndefined();
    // Supplier and supplier-status columns in red.
    expect(out.rows[1].bad).toEqual([1, 2]);
    expect(out.rows[1].cells[2]).toContain("Usual supplier closed");
  });
  it("counts a rejected delivery from an unapproved supplier once", () => {
    const out = deliveryCheckRows(
      [
        {
          ...base,
          outcome: "rejected",
          issue: "Too warm",
          supplier_status_at_delivery: "suspended",
          unapproved_reason: "Emergency order",
        },
      ],
      t,
      names,
    );
    expect(out.problemCount).toBe(1);
    expect(out.rejected).toBe(1);
    expect(out.unapproved).toBe(1);
    expect(out.rows[0].bad).toEqual([1, 2, 8, 9]);
  });
  it("leaves the status column blank for a delivery with no supplier link", () => {
    const out = deliveryCheckRows([{ ...base, supplier_status_at_delivery: null }], t, names);
    expect(out.rows[0].cells[2]).toBe("");
    expect(out.problemCount).toBe(0);
  });
});

describe("deliveryTooWarm", () => {
  it("warns about chilled food above 8 °C that was accepted without an issue", () => {
    expect(deliveryTooWarm("accepted", 12)).toBe(true);
    expect(deliveryTooWarm("accepted", 8)).toBe(false);
    expect(deliveryTooWarm("accepted", null)).toBe(false);
    expect(deliveryTooWarm("accepted_with_issue", 12)).toBe(false);
  });
});

describe("the frozen column of the delivery report", () => {
  const col = (label: string) => ({ label });
  const columns = "received supplier status items chilled frozen packaging dates outcome issue by"
    .split(" ")
    .map(col);
  const report = (frozen: (number | null)[]) => {
    const { rows } = deliveryCheckRows(
      frozen.map((frozen_temp_c) => ({ ...base, frozen_temp_c, packaging_ok: false })),
      t,
      () => "",
    );
    return withoutFrozen({ columns, rows });
  };

  it("goes when nothing in view has a reading, and the red cells move with it", () => {
    const { columns: cols, rows } = report([null, null]);
    expect(cols.map((c) => c.label)).not.toContain("frozen");
    expect(rows[0].cells).toHaveLength(cols.length);
    expect(rows[0].bad!.map((i) => cols[i].label)).toEqual(["packaging"]);
  });

  it("stays when an old delivery has one", () => {
    const { columns: cols, rows } = report([null, -19]);
    expect(cols).toEqual(columns);
    expect(rows[1].cells[5]).toBe("-19 °C");
    expect(rows[1].bad).toEqual([6]);
  });
});
