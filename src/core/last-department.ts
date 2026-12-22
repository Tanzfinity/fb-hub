/**
 * Kinds of department (departments.kind) whose work passes to the other departments' managers when a
 * property has none of that kind left (the "or absent" rules in SQL, such as
 * private.rls_department_kind_or_absent_locations). Used only to warn before one is removed.
 */
const KINDS_THAT_PASS_ON = [
  "kitchen",
  "bar",
  "events",
  "housekeeping",
  "reception",
  "maintenance",
] as const;

export type KindThatPassesOn = (typeof KINDS_THAT_PASS_ON)[number];

type Department = { id: string; kind: string; location_id: string | null };

/**
 * The kind, when this is the property's last active department of a kind that passes on and other
 * departments stay there to take it over; else null. A department for every property counts.
 */
export function lastOfItsKind(
  dept: Department,
  active: readonly Department[],
  locationId: string,
): KindThatPassesOn | null {
  const kind = KINDS_THAT_PASS_ON.find((k) => k === dept.kind);
  if (!kind) return null;
  const others = active.filter(
    (d) => d.id !== dept.id && (d.location_id === null || d.location_id === locationId),
  );
  return others.length > 0 && !others.some((d) => d.kind === kind) ? kind : null;
}
