"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, Loader2, X } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images";
import { setActionStatus } from "../actions";

/** The owner says what was done, with an optional photo of the fix. */
export function ActionDoneForm({
  orgSlug,
  orgId,
  userId,
  actionId,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  actionId: string;
}) {
  const t = useTranslations("audits.action");
  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [photoState, setPhotoState] = useState<"idle" | "uploading" | "error">("idle");

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoState("uploading");
    try {
      const blob = await compressImage(file);
      const path = `${orgId}/${userId}/${crypto.randomUUID()}.jpg`;
      const { error } = await createClient()
        .storage.from("audit-photos")
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      setPhoto({ path, preview: URL.createObjectURL(blob) });
      setPhotoState("idle");
    } catch {
      setPhotoState("error");
    }
  }

  return (
    <ActionForm action={setActionStatus}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="actionId" value={actionId} />
      <input type="hidden" name="status" value="done" />
      <input type="hidden" name="photoPath" value={photo?.path ?? ""} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="action-done-note">{t("whatWasDone")}</Label>
        <Textarea
          id="action-done-note"
          name="note"
          rows={3}
          required
          minLength={3}
          maxLength={2000}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          {t("photo")}
          <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
        </span>
        {photo ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own photo */}
            <img
              src={photo.preview}
              alt={t("photoPreview")}
              className="border-border size-28 rounded-md border object-cover"
            />
            <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(null)}>
              <X aria-hidden />
              {t("removePhoto")}
            </Button>
          </div>
        ) : (
          <label className="border-input bg-surface hover:bg-surface-muted has-focus-visible:outline-ring relative flex min-h-12 cursor-pointer items-center justify-center gap-2 self-start rounded-md border-[1.5px] border-dashed px-4 text-sm font-semibold has-focus-visible:outline-2">
            {photoState === "uploading" ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              <Camera className="size-5" aria-hidden />
            )}
            {photoState === "uploading" ? t("photoUploading") : t("addPhoto")}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={photoState === "uploading"}
              onChange={(e) => void onPhoto(e.target.files?.[0])}
            />
          </label>
        )}
        {photoState === "error" ? <Alert tone="warning">{t("photoFailed")}</Alert> : null}
      </div>
      <SubmitButton className="self-start" disabled={photoState === "uploading"}>
        {t("markDone")}
      </SubmitButton>
    </ActionForm>
  );
}
