/**
 * Food waste log: pure helpers for the quick waste panel and the week's most wasted list.
 * Money is integer pence; dates are YYYY-MM-DD in the business's time zone.
 */

export type WasteWeekRow = {
  item_id: string;
  records: number;
  quantity: number;
  value_pence: number;
  prev_value_pence: number;
};

/** The Monday of the week holding `day` (YYYY-MM-DD), or null if it is not a real date. */
export function mondayOf(day: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return null;
  const back = (d.getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** The items wasted this week with the highest cost first (rows arrive sorted by the database). */
export function topWaste(rows: WasteWeekRow[], limit = 5): WasteWeekRow[] {
  return rows
    .filter((r) => r.records > 0)
    .sort((a, b) => b.value_pence - a.value_pence || a.item_id.localeCompare(b.item_id))
    .slice(0, limit);
}

export function wasteWeekTotals(rows: WasteWeekRow[]) {
  return rows.reduce(
    (t, r) => ({
      valuePence: t.valuePence + Number(r.value_pence),
      prevValuePence: t.prevValuePence + Number(r.prev_value_pence),
      records: t.records + r.records,
    }),
    { valuePence: 0, prevValuePence: 0, records: 0 },
  );
}

/** Item ids wasted most often (ties: most recently), for one-tap buttons. */
export function oftenWasted(
  moves: { item_id: string; occurred_at: string }[],
  limit = 6,
): string[] {
  const seen = new Map<string, { n: number; last: string }>();
  for (const m of moves) {
    const s = seen.get(m.item_id);
    if (!s) seen.set(m.item_id, { n: 1, last: m.occurred_at });
    else {
      s.n += 1;
      if (m.occurred_at > s.last) s.last = m.occurred_at;
    }
  }
  return [...seen.entries()]
    .sort(([, a], [, b]) => b.n - a.n || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([id]) => id);
}

export function filterItems<T extends { name: string }>(items: T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase("en-GB");
  if (!q) return items;
  return items.filter((i) => i.name.toLocaleLowerCase("en-GB").includes(q));
}
