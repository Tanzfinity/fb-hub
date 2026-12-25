type Times = { id: string; starts_at: string; ends_at: string };

/** The person's own shift at the same time as one offered to them, or null. */
export function clashingShift<S extends Times>(offered: Times, own: S[]): S | null {
  const at = (iso: string) => new Date(iso).getTime();
  return (
    own.find(
      (s) =>
        s.id !== offered.id &&
        at(s.starts_at) < at(offered.ends_at) &&
        at(s.ends_at) > at(offered.starts_at),
    ) ?? null
  );
}
