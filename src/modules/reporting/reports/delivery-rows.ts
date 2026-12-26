import type { ListRow } from "./list";

/** A delivery check as the report reads it. */
export type DeliveryCheck = {
  id: string;
  location_id: string;
  supplier_name: string;
  items: string | null;
  invoice_ref: string | null;
  chilled_temp_c: number | null;
  frozen_temp_c: number | null;
  packaging_ok: boolean | null;
  dates_ok: boolean | null;
  outcome: string;
  issue: string | null;
  recorded_by: string | null;
  recorded_at: string;
  supplier_status_at_delivery: string | null;
  unapproved_reason: string | null;
};

/** The frozen column: only older deliveries have a reading (now logged in the kitchen's checks). */
const FROZEN = 5;

/** The table without its frozen column when no delivery in view has a frozen reading. */
export function withoutFrozen<C>(table: { columns: C[]; rows: ListRow[] }) {
  if (table.rows.some((r) => r.cells[FROZEN] !== "")) return table;
  const keep = (_: unknown, i: number) => i !== FROZEN;
  return {
    columns: table.columns.filter(keep),
    rows: table.rows.map((r) => ({
      ...r,
      cells: r.cells.filter(keep),
      bad: r.bad?.map((i) => (i > FROZEN ? i - 1 : i)),
    })),
  };
}

type T = (key: string, values?: Record<string, string | number>) => string;

const deg = (v: number | string | null) =>
  v === null || v === undefined ? "" : `${Number(v).toLocaleString("en-GB")} °C`;

/**
 * Rows of the delivery-checks report. Red: packaging or dates not OK, a rejected delivery or
 * one with an issue, and (supplier and supplier-status columns) a delivery taken from a
 * supplier that was not approved at the time, which always carries the reason given.
 * `problemCount` counts each delivery with a problem once.
 */
export function deliveryCheckRows(
  deliveries: DeliveryCheck[],
  t: T,
  names: (id: string | null) => string,
  stamp: (iso: string) => string = (iso) => iso,
) {
  const yesNo = (v: boolean | null) => (v === null ? "" : v ? t("ok") : t("notOk"));
  let rejected = 0;
  let withIssue = 0;
  let unapproved = 0;
  let problemCount = 0;
  const rows: ListRow[] = deliveries.map((d) => {
    const outcomeProblem = d.outcome !== "accepted";
    const fromUnapproved = d.unapproved_reason !== null;
    if (d.outcome === "rejected") rejected++;
    if (d.outcome === "accepted_with_issue") withIssue++;
    if (fromUnapproved) unapproved++;
    if (outcomeProblem || fromUnapproved) problemCount++;
    const bad: number[] = [];
    if (fromUnapproved) bad.push(1, 2);
    if (d.packaging_ok === false) bad.push(6);
    if (d.dates_ok === false) bad.push(7);
    if (outcomeProblem) bad.push(8, 9);
    const status = d.supplier_status_at_delivery
      ? t(`supplierStatus.${d.supplier_status_at_delivery}`)
      : "";
    return {
      locationId: d.location_id,
      cells: [
        stamp(d.recorded_at),
        d.supplier_name,
        fromUnapproved
          ? t("unapprovedCell", { status, reason: d.unapproved_reason ?? "" })
          : status,
        [d.items, d.invoice_ref && t("invoice", { ref: d.invoice_ref })]
          .filter(Boolean)
          .join(" · "),
        deg(d.chilled_temp_c),
        deg(d.frozen_temp_c),
        yesNo(d.packaging_ok),
        yesNo(d.dates_ok),
        t(`outcome.${d.outcome}`),
        d.issue ?? "",
        names(d.recorded_by),
      ],
      bad: bad.length ? bad : undefined,
    };
  });
  return { rows, rejected, withIssue, unapproved, problemCount };
}
