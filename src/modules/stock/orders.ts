import type { StockUnit } from "./constants";

/** What public.st_open_orders() returns: orders that something is still to come of. */
export type OpenOrder = {
  id: string;
  supplier_id: string;
  supplier: string;
  ordered_on: string;
  expected_on: string | null;
  /** Something of it came already. */
  started: boolean;
  lines: {
    item_id: string;
    name: string;
    unit: StockUnit;
    quantity: number;
    arrived: number;
    to_come: number;
    /** Only for somebody who manages stock. */
    unit_cost_exact?: number;
  }[];
};

/** How much of each item is on its way, over all orders. */
export function onOrder(orders: OpenOrder[]): Map<string, number> {
  const sum = new Map<string, number>();
  for (const l of orders.flatMap((o) => o.lines))
    if (l.to_come > 0)
      sum.set(l.item_id, Math.round(((sum.get(l.item_id) ?? 0) + l.to_come) * 1000) / 1000);
  return sum;
}

/** What is left to order when some is on its way; null when that is enough. */
export const stillToOrder = (suggested: number, coming: number | undefined) => {
  const left = Math.round((suggested - (coming ?? 0)) * 1000) / 1000;
  return left > 0 ? left : null;
};
