import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HEADER_PHOTO_BUCKET } from "@/components/brand/header-backgrounds";

/**
 * Removes a person's Overview header photos in one business, after they are deleted from it.
 * Storage policies allow this only for a people manager and only once the person's
 * membership is deleted. Best effort: a file left behind is visible to nobody.
 */
export async function removeHeaderPhotos(
  supabase: SupabaseClient,
  orgId: string,
  userId: string,
): Promise<void> {
  const folder = `${orgId}/${userId}`;
  const bucket = supabase.storage.from(HEADER_PHOTO_BUCKET);
  const { data, error } = await bucket.list(folder, { limit: 100 });
  if (error || !data?.length) return;
  await bucket.remove(data.map((file) => `${folder}/${file.name}`));
}
