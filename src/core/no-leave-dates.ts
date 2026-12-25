export type NoLeaveDate = {
  location_id: string | null;
  name: string;
  starts_on: string;
  ends_on: string;
};

/**
 * Dates with no leave, once each. The same closed dates are kept once per property, so a person at
 * two of them would read every line twice: the properties are joined on one line instead, and named
 * only when the dates do not cover every property the person works with.
 */
export function noLeaveDates(rows: NoLeaveDate[], properties: { id: string; name: string }[]) {
  const nameOf = new Map(properties.map((p) => [p.id, p.name]));
  const lines = new Map<string, { row: NoLeaveDate; at: Set<string>; everywhere: boolean }>();
  for (const row of rows) {
    const key = JSON.stringify([row.name, row.starts_on, row.ends_on]);
    const line = lines.get(key) ?? { row, at: new Set<string>(), everywhere: false };
    if (row.location_id) line.at.add(row.location_id);
    else line.everywhere = true;
    lines.set(key, line);
  }
  return [...lines.entries()].map(([key, { row, at, everywhere }]) => ({
    key,
    name: row.name,
    from: row.starts_on,
    to: row.ends_on,
    at:
      everywhere || properties.every((p) => at.has(p.id))
        ? []
        : [...at].flatMap((id) => nameOf.get(id) ?? []),
  }));
}
