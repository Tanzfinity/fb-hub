/** Pure rules of the phone's cards (owner's pictures, 27/12/2026). */

export type BriefingRow = { id: string; title: string; location_id: string | null };

/** Today's briefings for the property shown: its own and those for the whole business. */
export function briefingsHere<T extends BriefingRow>(
  rows: readonly T[],
  locationIds: readonly string[],
): T[] {
  return rows.filter((b) => b.location_id === null || locationIds.includes(b.location_id));
}

/** Where the briefing card goes: the briefing itself when there is one, else the list. */
export const briefingHref = (base: string, rows: readonly BriefingRow[]): string =>
  rows.length === 1 ? `${base}/briefings/${rows[0].id}` : `${base}/briefings`;
