"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, Loader2, X } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images";
import { reportJob } from "../actions";
import { JOB_PRIORITIES, type JobKind } from "../constants";

type Asset = { id: string; name: string; location_id: string };

/** Phone-first form: report a fault (anyone) or plan a service (managers). */
export function JobForm({
  orgSlug,
  orgId,
  userId,
  kind,
  locations,
  assets,
  defaultLocationId,
  defaultAssetId,
  defaultTitle,
  defaultDetails,
  source,
  canSetDue,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  kind: JobKind;
  locations: { id: string; name: string }[];
  assets: Asset[];
  defaultLocationId: string | null;
  defaultAssetId?: string | null;
  defaultTitle?: string;
  defaultDetails?: string;
  source?: { type: "handover" | "incident"; id: string } | null;
  canSetDue: boolean;
}) {
  const t = useTranslations("maintenance");
  const [locationId, setLocationId] = useState(defaultLocationId ?? locations[0]?.id ?? "");
  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [photoState, setPhotoState] = useState<"idle" | "uploading" | "error">("idle");
  const service = kind === "service";

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    if (!navigator.onLine) {
      setPhotoState("error");
      return;
    }
    setPhotoState("uploading");
    try {
      const blob = await compressImage(file);
      const path = `${orgId}/${userId}/${crypto.randomUUID()}.jpg`;
      const { error } = await createClient()
        .storage.from("maintenance-photos")
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      setPhoto({ path, preview: URL.createObjectURL(blob) });
      setPhotoState("idle");
    } catch {
      setPhotoState("error");
    }
  }

  const siteAssets = assets.filter((a) => a.location_id === locationId);

  return (
    <ActionForm action={reportJob} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="photoPath" value={photo?.path ?? ""} />
      <input type="hidden" name="sourceType" value={source?.type ?? "manual"} />
      <input type="hidden" name="sourceId" value={source?.id ?? ""} />
      <ClientIdField />

      <div className="flex flex-col gap-2">
        <Label htmlFor="job-title">{service ? t("form.serviceTitle") : t("form.title")}</Label>
        <Input
          id="job-title"
          name="title"
          required
          minLength={3}
          maxLength={120}
          defaultValue={defaultTitle}
          placeholder={service ? t("form.serviceTitlePlaceholder") : t("form.titlePlaceholder")}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="job-details">
          {t("form.details")}
          <span className="text-muted-foreground ml-1 font-normal">({t("form.optional")})</span>
        </Label>
        <Textarea
          id="job-details"
          name="details"
          rows={4}
          maxLength={2000}
          defaultValue={defaultDetails}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="job-location">{t("form.location")}</Label>
          <Select
            id="job-location"
            name="locationId"
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            required
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="job-asset">{t("form.equipment")}</Label>
          <Select
            id="job-asset"
            name="assetId"
            key={locationId}
            defaultValue={
              defaultAssetId && siteAssets.some((a) => a.id === defaultAssetId)
                ? defaultAssetId
                : ""
            }
            required={service}
          >
            <option value="">{t("form.noEquipment")}</option>
            {siteAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <fieldset>
        <legend className="mb-3 text-sm font-medium">{t("form.priority")}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {JOB_PRIORITIES.map((p) => (
            <label
              key={p}
              className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring relative flex min-h-12 cursor-pointer items-center justify-center rounded-md border-[1.5px] px-3 text-sm font-medium has-focus-visible:outline-2"
            >
              <input
                type="radio"
                name="priority"
                value={p}
                defaultChecked={p === "normal"}
                className="sr-only"
              />
              {t(`priorities.${p}`)}
            </label>
          ))}
        </div>
        <p className="text-muted-foreground mt-2 text-sm">{t("form.priorityHint")}</p>
      </fieldset>

      {canSetDue ? (
        <div className="flex flex-col gap-2 sm:max-w-xs">
          <Label htmlFor="job-due">
            {t("form.dueOn")}
            {service ? null : (
              <span className="text-muted-foreground ml-1 font-normal">({t("form.optional")})</span>
            )}
          </Label>
          <Input id="job-due" name="dueOn" type="date" required={service} />
        </div>
      ) : null}

      {service ? null : (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            {t("form.photo")}
            <span className="text-muted-foreground ml-1 font-normal">({t("form.optional")})</span>
          </span>
          {photo ? (
            <div className="flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own photo */}
              <img
                src={photo.preview}
                alt={t("form.photoPreview")}
                className="border-border size-28 rounded-md border object-cover"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11 sm:h-9"
                onClick={() => setPhoto(null)}
              >
                <X aria-hidden />
                {t("form.removePhoto")}
              </Button>
            </div>
          ) : (
            <label className="border-input bg-surface hover:bg-surface-muted has-focus-visible:outline-ring relative flex min-h-12 cursor-pointer items-center justify-center gap-2 self-start rounded-md border-[1.5px] border-dashed px-4 text-sm font-semibold has-focus-visible:outline-2">
              {photoState === "uploading" ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : (
                <Camera className="size-5" aria-hidden />
              )}
              {photoState === "uploading" ? t("form.photoUploading") : t("form.addPhoto")}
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
          {photoState === "error" ? <Alert tone="warning">{t("form.photoFailed")}</Alert> : null}
        </div>
      )}

      {service ? null : <p className="text-muted-foreground text-sm">{t("form.emergency")}</p>}

      <SubmitButton className="w-full sm:w-auto sm:self-start">
        {service ? t("form.submitService") : t("form.submit")}
      </SubmitButton>
    </ActionForm>
  );
}
