/** A plan or module grant as the admin business page receives it. */
export type Grant = {
  id: string;
  kind: "module" | "package";
  module_key: string | null;
  package_key: string | null;
  source: string;
  valid_from: string;
  valid_to: string | null;
  note: string | null;
  active: boolean;
};

/**
 * Grants that start after `now`, soonest first. A cancelled future grant ends on its start
 * date (zero length), so it is left out.
 */
export function scheduledGrants(grants: readonly Grant[], now: string): Grant[] {
  const t = Date.parse(now);
  return grants
    .filter(
      (g) =>
        Date.parse(g.valid_from) > t &&
        (g.valid_to === null || Date.parse(g.valid_to) > Date.parse(g.valid_from)),
    )
    .sort((a, b) => Date.parse(a.valid_from) - Date.parse(b.valid_from));
}
