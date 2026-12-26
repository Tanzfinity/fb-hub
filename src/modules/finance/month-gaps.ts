import type { FinanceMonth } from "./data";
import {
  daysToAsk,
  missingByProperty,
  unanswered,
  usesAccounts,
  type MissingLine,
} from "./missing";
import { lineStateAt, locationsIn, type FinanceSetup } from "./setup";

/** What a month still needs, by property (null: the business itself), for the list of the overview and for its count. Pure. */
export function monthGaps(
  setup: FinanceSetup,
  { rows, days }: Pick<FinanceMonth, "rows" | "days">,
  month: string,
) {
  // With accounts of the whole business the properties' own figures are not added, so nothing is asked of them.
  const whole = setup.whole_business && usesAccounts(rows, null);
  const properties = whole ? [] : locationsIn(setup, month);
  const asked = whole ? rows.filter((r) => r.location_id === null) : rows;
  const missing: Map<string | null, MissingLine[]> = missingByProperty(asked, (place, line) =>
    lineStateAt(properties.find((l) => l.id === place)?.line_choices ?? [], line, month),
  );
  // Only the whole business can answer these. The others are told that they are not in their list.
  if (setup.whole_business) {
    const below = unanswered(
      asked,
      properties.map((l) => l.id),
    );
    if (below.length) missing.set(null, [...(missing.get(null) ?? []), ...below]);
  }
  const open = new Map(
    properties.map((l) => [l.id, daysToAsk(days.get(l.id) ?? [], missing.get(l.id))]),
  );
  const counts = new Map<string | null, number>();
  for (const place of new Set([...missing.keys(), ...open.keys()])) {
    const n = (missing.get(place)?.length ?? 0) + (place && open.get(place)?.length ? 1 : 0);
    if (n) counts.set(place, n);
  }
  return { whole, properties, missing, days: open, counts, complete: counts.size === 0 };
}
