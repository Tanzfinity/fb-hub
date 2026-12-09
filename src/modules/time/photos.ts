import type { KioskAction } from "./kiosk-pad";

/** A clock_photos record as read for timesheets (RLS: the person and their time managers). */
export type ClockPhotoRow = {
  id: string;
  entry_id: string | null;
  kind: KioskAction;
  taken_at: string;
  path: string | null;
  no_photo_reason: string | null;
  purged_at: string | null;
};

export type ClockPhoto = {
  id: string;
  kind: KioskAction;
  takenAt: string;
  /** photo: stored and viewable; none: no photo taken or it never arrived; deleted: after 60 days. */
  state: "photo" | "none" | "deleted";
  url?: string;
};

/** Groups photo records by time entry, oldest first, with their signed links. */
export function groupPhotos(
  rows: ClockPhotoRow[],
  signed: ReadonlyMap<string, string>,
): Map<string, ClockPhoto[]> {
  const out = new Map<string, ClockPhoto[]>();
  const sorted = [...rows].sort((a, b) => a.taken_at.localeCompare(b.taken_at));
  for (const r of sorted) {
    if (!r.entry_id) continue;
    const url = r.path ? signed.get(r.path) : undefined;
    const photo: ClockPhoto = {
      id: r.id,
      kind: r.kind,
      takenAt: r.taken_at,
      state: r.purged_at ? "deleted" : url ? "photo" : "none",
      ...(url ? { url } : {}),
    };
    const list = out.get(r.entry_id) ?? [];
    list.push(photo);
    out.set(r.entry_id, list);
  }
  return out;
}
