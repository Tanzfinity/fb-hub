"use server";

import { z } from "zod";
import {
  HEADER_BACKGROUNDS,
  HEADER_PHOTO_BUCKET,
  isOwnHeaderPhotoPath,
} from "@/components/brand/header-backgrounds";
import { SLUG_PATTERN } from "@/core/schemas";
import { ActionError, runAction } from "@/core/server-action";

/**
 * Saves the signed-in person's Overview header background to their account
 * (`set_header_background()`, which checks membership, the value and the photo again).
 * Workspace → own choice only (no permission: everyone may choose their own) → Zod → write.
 * A photo must be in the person's own folder of this business, and never in the demo. The
 * photo it replaces is removed from storage (own folder only); a failed removal leaves a
 * file only that person can see, so it is not reported.
 */

const input = z.object({
  orgSlug: z.string().regex(SLUG_PATTERN),
  background: z.enum([...HEADER_BACKGROUNDS, "photo"]),
  photoPath: z.string().max(300).optional(),
});

export type SaveHeaderBackgroundResult = { status: "ok" } | { status: "error"; message: string };

export async function saveHeaderBackground(raw: {
  orgSlug: string;
  background: string;
  photoPath?: string;
}): Promise<SaveHeaderBackgroundResult> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { status: "error", message: "" };
  const { orgSlug, background, photoPath } = parsed.data;

  const result = await runAction(
    { orgSlug },
    { namespace: "app.dashboard.background", revalidate: false },
    async ({ ws, supabase, t }) => {
      const org = ws.organisation.id;
      const user = ws.user.id;
      if (background === "photo") {
        if (ws.user.isAnonymous || !photoPath || !isOwnHeaderPhotoPath(photoPath, org, user)) {
          throw new ActionError(t("photoFailed"));
        }
      }
      const { data: replaced, error } = await supabase.rpc("set_header_background", {
        p_org: org,
        p_background: background,
        p_photo_path: background === "photo" ? photoPath! : null,
      });
      if (error) throw new ActionError(t("saveFailed"));
      if (typeof replaced === "string" && isOwnHeaderPhotoPath(replaced, org, user)) {
        await supabase.storage.from(HEADER_PHOTO_BUCKET).remove([replaced]);
      }
    },
  );
  return result.status === "success"
    ? { status: "ok" }
    : { status: "error", message: result.message ?? "" };
}
