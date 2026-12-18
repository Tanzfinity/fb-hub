/**
 * Recipe costing display logic. The database (rc_costing) works out every stored figure; these
 * helpers show them and preview a price before it is saved, using the same rules:
 * net = price ÷ (1 + VAT), GP % = (net − cost) ÷ net, food cost % = cost ÷ net, 1 decimal place.
 */
import type { StockUnit } from "./constants";

export const VAT_RATES = [20, 5, 0] as const;
export type VatRate = (typeof VAT_RATES)[number];

/** Units that convert to each other; any other unit must match the stock item's unit. */
export const UNIT_GROUPS: readonly (readonly StockUnit[])[] = [
  ["g", "kg"],
  ["ml", "litre"],
];

/** The units a recipe line may use for a stock item counted in `itemUnit`. */
export function unitsFor(itemUnit: StockUnit): StockUnit[] {
  const group = UNIT_GROUPS.find((g) => g.includes(itemUnit));
  return group ? [...group] : [itemUnit];
}

/** Rounds half away from zero to one decimal place, as PostgreSQL's round() does. */
function round1(n: number): number {
  return (Math.sign(n) * Math.round(Math.abs(n) * 10)) / 10;
}

/** The price without VAT, in (fractional) pence. */
export function netPence(pricePence: number, vatRate: VatRate): number {
  return pricePence / (1 + vatRate / 100);
}

/** Expected gross profit as a % of the net price, 1 decimal place; null when there is no price. */
export function gpPct(costPence: number, pricePence: number, vatRate: VatRate): number | null {
  if (!(pricePence > 0)) return null;
  const net = netPence(pricePence, vatRate);
  return round1(((net - costPence) / net) * 100);
}

export type CostStatus = "incomplete" | "noPrice" | "below" | "ok";

/** One status per dish at a site, in order of what needs sorting first. */
export function costStatus(row: {
  complete: boolean;
  price_pence: number | null;
  below_target: boolean;
}): CostStatus {
  if (!row.complete) return "incomplete";
  if (row.price_pence == null) return "noPrice";
  return row.below_target ? "below" : "ok";
}

/** 78 → "78.0%". */
export function formatPct(n: number): string {
  return `${round1(n).toFixed(1)}%`;
}

/** A cost move worth pointing out: 5% or more either way since the price was set. */
export function costMoved(pct: number | null): boolean {
  return pct != null && Math.abs(pct) >= 5;
}

/**
 * The error that should make a dish's costing card show as failed. A dish with no costing yet has no
 * lines to price, so the database's refusal to list them is not a failure.
 */
export function dishLoadError<E>(input: {
  costed: boolean;
  errors: readonly (E | null)[];
  pricedError: E | null;
}): E | null {
  return input.errors.find((e) => e != null) ?? (input.costed ? input.pricedError : null) ?? null;
}
