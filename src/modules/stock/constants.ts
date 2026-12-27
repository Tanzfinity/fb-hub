/**
 * Stock module: shared lists and pure helpers (no database), so they can be unit-tested.
 * Quantities are numbers with up to 3 decimals; money is integer pence.
 */

export const STOCK_CATEGORIES = [
  "food",
  "soft_drinks",
  "alcohol",
  "cleaning",
  "packaging",
  "other",
] as const;
export type StockCategory = (typeof STOCK_CATEGORIES)[number];

export const STOCK_UNITS = [
  "each",
  "kg",
  "g",
  "litre",
  "ml",
  "bottle",
  "case",
  "pack",
  "box",
  "portion",
] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];

/** Units that are counted in whole numbers when ordering. */
const WHOLE_UNITS: ReadonlySet<StockUnit> = new Set([
  "each",
  "bottle",
  "case",
  "pack",
  "box",
  "portion",
]);

export const WASTE_REASONS = [
  "out_of_date",
  "spoiled",
  "damaged",
  "over_production",
  "returned",
  "other",
] as const;
export type WasteReason = (typeof WASTE_REASONS)[number];

/** Used, not wasted: taken off the stock like waste, and in no waste figure (private.st_is_waste). */
export const GIVEN_REASONS = ["staff_meal", "free_item"] as const;
export const isGiven = (reason: string | null) =>
  (GIVEN_REASONS as readonly string[]).includes(reason ?? "");

export const ADJUST_REASONS = ["correction", "transfer", "supplier_return", "other"] as const;
export type AdjustReason = (typeof ADJUST_REASONS)[number];

export const MOVEMENT_KINDS = ["opening", "delivery", "waste", "count", "adjustment"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const STOCKTAKE_STATUS_TONE = {
  in_progress: "info",
  submitted: "warning",
  approved: "success",
  cancelled: "neutral",
} as const;

export const MAX_QUANTITY = 1_000_000;
export const MAX_DELIVERY_LINES = 200;

const QTY = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });

/** 12.5 → "12.5", 1000 → "1,000". */
export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return QTY.format(value);
}

/**
 * Parses a typed quantity ("12", "0.5", "1,250") into a number with at most 3 decimals.
 * Returns null for anything else, negatives or more than the maximum.
 */
export function parseQuantity(input: string): number | null {
  const clean = input.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,3})?$/.test(clean)) return null;
  const value = Number(clean);
  return Number.isFinite(value) && value <= MAX_QUANTITY ? value : null;
}

export type LevelItem = {
  on_hand: number;
  par_level: number | null;
  reorder_level: number | null;
  unit: StockUnit;
};

export type StockLevel = "out" | "low" | "ok" | "untracked";

/** Out (nothing left), low (at or below the reorder level), ok, or untracked (no reorder level). */
export function stockLevel(item: LevelItem): StockLevel {
  if (item.on_hand <= 0) return "out";
  if (item.reorder_level === null) return "untracked";
  return item.on_hand <= item.reorder_level ? "low" : "ok";
}

export const LEVEL_TONE = {
  out: "danger",
  low: "warning",
  ok: "success",
  untracked: "neutral",
} as const;

/**
 * How much to order to get back to par: par − on hand, rounded up to a whole unit for
 * countable units and to 3 decimals otherwise. Without a par level, twice the reorder
 * level is the target. Null when nothing is needed or no level is set.
 */
export function suggestedOrder(item: LevelItem): number | null {
  if (item.reorder_level === null || item.on_hand > item.reorder_level) return null;
  const target = item.par_level ?? item.reorder_level * 2;
  const need = target - Math.max(item.on_hand, 0);
  if (need <= 0) return null;
  if (WHOLE_UNITS.has(item.unit)) return Math.ceil(need - 1e-9);
  return Math.ceil(need * 1000 - 1e-6) / 1000;
}

/** Value in pence of a quantity at a cost per unit (rounded to the penny). */
export function valuePence(quantity: number, unitCostPence: number): number {
  return Math.round(quantity * unitCostPence);
}

export type OrderLine<T> = T & { suggested: number };

/** Groups items that need ordering by supplier (null = no supplier), suppliers by name. */
export function orderList<T extends LevelItem & { supplier_id: string | null; name: string }>(
  items: T[],
  supplierName: (id: string) => string | undefined,
): { supplierId: string | null; supplier: string | null; lines: OrderLine<T>[] }[] {
  const groups = new Map<string | null, OrderLine<T>[]>();
  for (const item of items) {
    const suggested = suggestedOrder(item);
    if (suggested === null) continue;
    const key = item.supplier_id && supplierName(item.supplier_id) ? item.supplier_id : null;
    const list = groups.get(key) ?? [];
    list.push({ ...item, suggested });
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([supplierId, lines]) => ({
      supplierId,
      supplier: supplierId ? (supplierName(supplierId) ?? null) : null,
      lines: lines.sort((a, b) => a.name.localeCompare(b.name, "en-GB")),
    }))
    .sort((a, b) => {
      if (a.supplier === null) return 1;
      if (b.supplier === null) return -1;
      return a.supplier.localeCompare(b.supplier, "en-GB");
    });
}

/** The count that applies for each item in a stocktake: the latest one. */
export function latestCounts(
  counts: { item_id: string; quantity: number; counted_at: string; received_at?: string }[],
): Map<string, number> {
  const best = new Map<string, { q: number; at: string; rec: string }>();
  for (const c of counts) {
    const prev = best.get(c.item_id);
    const rec = c.received_at ?? "";
    if (!prev || c.counted_at > prev.at || (c.counted_at === prev.at && rec > prev.rec)) {
      best.set(c.item_id, { q: Number(c.quantity), at: c.counted_at, rec });
    }
  }
  return new Map([...best.entries()].map(([k, v]) => [k, v.q]));
}
