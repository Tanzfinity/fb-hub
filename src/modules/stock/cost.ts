import { formatPence } from "@/core/money";
import { parseQuantity } from "./constants";

/**
 * The cost of one unit, in pence to a ten-thousandth, as the database keeps it
 * (st_items.unit_cost_exact). People type a price and how many units it buys:
 * £4.00 for 1,000 g is 0.4p a gram.
 */
export const MAX_UNIT_COST = 10_000_000;

/** null: no price typed. undefined: not an amount, or a cost too small to keep. */
export function unitCostOf(price: string, per: string): number | null | undefined {
  const clean = price.replace(/[£,\s]/g, "");
  if (clean === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return undefined;
  const units = per.trim() === "" ? 1 : parseQuantity(per);
  if (units === null || units <= 0) return undefined;
  const pence = Math.round(Number(clean) * 100);
  const cost = Math.round((pence * 10_000) / units) / 10_000;
  return (pence > 0 && cost === 0) || cost > MAX_UNIT_COST ? undefined : cost;
}

/** Packs of things that cost less than a penny each: grams and millilitres. */
const SMALL_PACKS = [1000, 100, 10, 750, 700, 500, 250];
const PACKS = Array.from({ length: 1000 }, (_, i) => i + 1);

/** A price and a number of units that give the same cost back: £4.00 for 1000, £4.55 for 12. */
export function priceFor(unitCost: number): { price: string; per: string } {
  const exact = Math.round(unitCost * 10_000);
  const paid = (per: number) => Math.round((exact * per) / 10_000);
  const per =
    exact === 0
      ? 1
      : ([...(exact < 10_000 ? SMALL_PACKS : []), ...PACKS].find(
          (n) => Math.round((paid(n) * 10_000) / n) === exact,
        ) ?? 10_000);
  return { price: (paid(per) / 100).toFixed(2), per: String(per) };
}

/** 180 → "£1.80", 0.4 → "0.4p", 150.25 → "£1.5025". */
export function formatUnitCost(unitCost: number): string {
  if (Number.isInteger(unitCost)) return formatPence(unitCost);
  if (unitCost < 1) return `${unitCost}p`;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 6,
  }).format(unitCost / 100);
}
