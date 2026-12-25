/** What still stops guests booking online. */

type Item = { name: string; online: boolean; archived_at: string | null; price_pence: number };
export type Blocker =
  | { kind: "department" | "hours" | "shifts" | "items" }
  | { kind: "price" | "package"; name: string };

/** What still stops guests booking online. The same rules as private.spa_online_items and the times. */
export function onlineBlockers(s: {
  department: boolean;
  /** opening-hours rows */
  hours: number;
  /** published shifts from now on for people who give treatments */
  shifts: number;
  treatments: (Item & { id: string; guests: number; needs_therapist: boolean })[];
  packages: (Item & { items: string[] })[];
}): Blocker[] {
  const out: Blocker[] = [];
  if (!s.department) out.push({ kind: "department" });
  if (!s.hours) out.push({ kind: "hours" });
  const byId = new Map(s.treatments.map((t) => [t.id, t]));
  const offered = <T extends Item>(list: T[]) => list.filter((i) => i.online && !i.archived_at);
  const treatments = offered(s.treatments);
  const packages = offered(s.packages);
  for (const i of [...treatments, ...packages]) {
    if (i.price_pence <= 0) out.push({ kind: "price", name: i.name });
  }
  const fits = (p: { items: string[] }) =>
    p.items.length > 0 &&
    p.items.every((id) => byId.get(id)?.guests === 1 && !byId.get(id)?.archived_at);
  for (const p of packages) if (!fits(p)) out.push({ kind: "package", name: p.name });
  const good = [
    ...treatments.filter((t) => t.price_pence > 0).map((t) => [t.id]),
    ...packages.filter((p) => p.price_pence > 0 && fits(p)).map((p) => p.items),
  ];
  if (!good.length) out.push({ kind: "items" });
  // a session without a therapist can be booked with nobody on the rota
  else if (!s.shifts && good.every((ids) => ids.some((id) => byId.get(id)?.needs_therapist))) {
    out.push({ kind: "shifts" });
  }
  return out;
}
