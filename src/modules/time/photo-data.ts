import "server-only";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { groupPhotos, type ClockPhoto, type ClockPhotoRow } from "./photos";

const BUCKET = "clock-photos";
const LINK_SECONDS = 3600;

/**
 * Clock photos for a property's week, grouped by time entry, with signed links (one
 * hour). RLS and the bucket's policy limit them to the person and their time managers.
 * Returns null if they can't be read, so the page leaves the photos out rather than
 * showing "No photo" by mistake.
 */
export async function loadClockPhotos(
  orgId: string,
  locationId: string,
  startIso: string,
  endIso: string,
): Promise<Map<string, ClockPhoto[]> | null> {
  const supabase = await createClient();
  // Clock-outs and breaks can fall up to a day after the week's last clock-in.
  const until = new Date(Date.parse(endIso) + 2 * 86_400_000).toISOString();
  const { data, error: readError } = await fetchAll((from, to) =>
    supabase
      .from("clock_photos")
      .select("id, entry_id, kind, taken_at, path, no_photo_reason, purged_at")
      .eq("organisation_id", orgId)
      .eq("location_id", locationId)
      .gte("taken_at", startIso)
      .lt("taken_at", until)
      .order("taken_at")
      .order("id")
      .range(from, to),
  );
  if (readError || !data) return null;
  const rows = data as ClockPhotoRow[];
  const paths = rows.flatMap((r) => (r.path && !r.purged_at ? [r.path] : []));
  const signed = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 200) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(paths.slice(i, i + 200), LINK_SECONDS);
    if (error) return null;
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  return groupPhotos(rows, signed);
}
