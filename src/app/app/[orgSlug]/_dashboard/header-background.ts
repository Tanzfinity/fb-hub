import "server-only";
import {
  HEADER_PHOTO_BUCKET,
  parseHeaderBackground,
  type HeaderBackground,
} from "@/components/brand/header-backgrounds";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";

export type HeaderBackgroundView = {
  /** What the picker shows as chosen. */
  selected: HeaderBackground | "photo";
  /** A one-hour signed URL for the person's own photo (private bucket), else null. */
  photoUrl: string | null;
};

/**
 * The person's own Overview background in this business (RLS: only their row is visible).
 * One primary-key read, plus a signed URL when it is a photo. Nothing saved yet, or a read
 * that fails, falls back to the part 1 device cookie and then the default, so the header
 * always draws something.
 */
export async function loadHeaderBackground(
  ws: Workspace,
  cookieValue: string | undefined,
): Promise<HeaderBackgroundView> {
  const fallback: HeaderBackgroundView = {
    selected: parseHeaderBackground(cookieValue),
    photoUrl: null,
  };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("header_backgrounds")
    .select("background, photo_path")
    .eq("organisation_id", ws.organisation.id)
    .eq("user_id", ws.user.id)
    .maybeSingle();
  if (error || !data) return fallback;
  if (data.background === "photo" && data.photo_path) {
    const { data: signed, error: signError } = await supabase.storage
      .from(HEADER_PHOTO_BUCKET)
      .createSignedUrl(data.photo_path, 3600);
    return signError || !signed?.signedUrl
      ? fallback
      : { selected: "photo", photoUrl: signed.signedUrl };
  }
  return { selected: parseHeaderBackground(data.background), photoUrl: null };
}
