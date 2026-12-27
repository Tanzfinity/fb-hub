/** What the business owns: the sums that the screens show. Pure. The database works out each value and each month. */

export type OwnedRow = {
  cost_pence: number;
  value_pence: number;
  month_pence: number;
  gone_on: string | null;
};

export function ownedTotals(all: OwnedRow[]) {
  const rows = all.filter((r) => r.gone_on === null);
  const sum = (of: (r: OwnedRow) => number) => rows.reduce((n, r) => n + of(r), 0);
  return {
    count: rows.length,
    cost: sum((r) => r.cost_pence),
    value: sum((r) => r.value_pence),
    month: sum((r) => r.month_pence),
  };
}

/**
 * What was bought in a year by the accounts, and how far the list is from it: closing less opening value, with the
 * depreciation and the value of what went added back. The same sum as public.fin_capex_check().
 */
export function accountsCheck(a: {
  opening: number | null;
  closing: number | null;
  depreciation: number | null;
  gone: number | null;
  purchases: number;
}) {
  const { opening, closing, depreciation, gone } = a;
  if (opening === null || closing === null || depreciation === null || gone === null) return null;
  const bought = closing - opening + depreciation + gone;
  return { bought, difference: a.purchases - bought };
}

export const lifeInWords = (months: number) => ({
  years: Math.floor(months / 12),
  months: months % 12,
});
