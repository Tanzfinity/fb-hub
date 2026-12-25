/**
 * Two properties can each have a "Kitchen". In a list for the whole business, the ones that share
 * a name are followed by their property.
 */
export function nameRepeatedDepartments<
  D extends { name: string; location_id: string | null },
  L extends { id: string; name: string },
>(departments: D[], locations: L[]): D[] {
  const key = (d: D) => d.name.trim().toLowerCase();
  const seen = new Map<string, number>();
  for (const d of departments) seen.set(key(d), (seen.get(key(d)) ?? 0) + 1);
  return departments.map((d) => {
    const place = locations.find((l) => l.id === d.location_id)?.name;
    return place && seen.get(key(d))! > 1 ? { ...d, name: `${d.name} (${place})` } : d;
  });
}
