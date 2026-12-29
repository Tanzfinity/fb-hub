"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images";
import { reportIssue } from "../actions";
import {
  FOOD_CATEGORIES,
  INCIDENT_KINDS,
  INCIDENT_SEVERITIES,
  type IncidentKind,
} from "../constants";

/** Phone-first "Report an issue" form: type, what happened, where, priority, optional photo. */
export function IssueForm({
  orgSlug,
  orgId,
  userId,
  locations,
  departments,
  defaultLocationId,
  defaultKind,
  accident,
}: {
  orgSlug: string;
  orgId: string;
  userId: string;
  locations: { id: string; name: string }[];
  departments: { id: string; name: string; location_id: string | null }[];
  defaultLocationId: string | null;
  defaultKind?: IncidentKind;
  /** The private accident record (HR), when the business keeps one: its questions and where they go. */
  accident?: { fields: React.ReactNode; action: typeof reportIssue };
}) {
  const t = useTranslations("incidents");
  const [kind, setKind] = useState<IncidentKind>(defaultKind ?? "maintenance");
  const [locationId, setLocationId] = useState(defaultLocationId ?? locations[0]?.id ?? "");
  const [photo, setPhoto] = useState<{ path: string; preview: string } | null>(null);
  const [photoState, setPhotoState] = useState<"idle" | "uploading" | "error">("idle");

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
        .storage.from("incident-photos")
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      setPhoto({ path, preview: URL.createObjectURL(blob) });
      setPhotoState("idle");
    } catch {
      setPhotoState("error");
    }
  }

  // Then the issue only says that an accident happened: no words or picture that could name somebody.
  const record = kind === "accident" ? accident : undefined;
  const siteDepartments = departments.filter((d) => d.location_id === locationId);

  return (
    <ActionForm action={record?.action ?? reportIssue} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="photoPath" value={record ? "" : (photo?.path ?? "")} />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium">{t("form.kind")}</legend>
        <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-4">
          {INCIDENT_KINDS.map((k) => {
            return (
              <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  data-controlled={kind === k}
                  type="radio"
                  name="kind"
                  value={k}
                  required
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="accent-primary size-5 shrink-0"
                />
                {t(`kinds.${k}`)}
              </label>
            );
          })}
        </div>
      </fieldset>

      {kind === "food_safety" ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium">{t("form.foodCategory")}</legend>
          <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">
            {FOOD_CATEGORIES.map((c) => (
              <label key={c} className="flex min-h-11 cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="foodCategory"
                  value={c}
                  required
                  className="accent-primary size-5 shrink-0"
                />
                {t(`foodCategories.${c}`)}
              </label>
            ))}
          </div>
          <p className="text-muted-foreground text-sm">{t("form.foodCategoryHint")}</p>
        </fieldset>
      ) : null}

      {record ? (
        <>
          <p className="text-muted-foreground text-sm">{t("form.accidentPrivate")}</p>
          {record.fields}
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor="issue-title">{t("form.title")}</Label>
          <Input
            id="issue-title"
            name="title"
            required
            minLength={3}
            maxLength={120}
            placeholder={t("form.titlePlaceholder")}
            aria-describedby={
              kind === "guest" || kind === "guest_request" ? "issue-guest-hint" : undefined
            }
          />
          {kind === "guest" || kind === "guest_request" ? (
            <p id="issue-guest-hint" className="text-muted-foreground text-sm">
              {t("guest.noNamesHint")}
            </p>
          ) : null}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="issue-description">
          {record ? t("form.makeSafe") : t("form.description")}
          <span className="text-muted-foreground ml-1 font-normal">({t("form.optional")})</span>
        </Label>
        <Textarea
          id="issue-description"
          name="description"
          rows={4}
          maxLength={2000}
          aria-describedby={record ? "issue-safe-hint" : undefined}
        />
        {record ? (
          <p id="issue-safe-hint" className="text-muted-foreground text-sm">
            {t("form.makeSafeHint")}
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="issue-location">{t("form.location")}</Label>
          <Select
            id="issue-location"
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
          <Label htmlFor="issue-department">{t("form.department")}</Label>
          <Select id="issue-department" name="departmentId" defaultValue="" key={locationId}>
            <option value="">{t("form.noDepartment")}</option>
            {siteDepartments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <fieldset>
        <legend className="mb-3 text-sm font-medium">{t("form.severity")}</legend>
        <div className="grid grid-cols-2 gap-x-4 sm:grid-cols-4">
          {INCIDENT_SEVERITIES.map((s) => (
            <label key={s} className="flex min-h-11 cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="severity"
                value={s}
                defaultChecked={s === "medium"}
                className="accent-primary size-5 shrink-0"
              />
              {t(`severities.${s}`)}
            </label>
          ))}
        </div>
        <p className="text-muted-foreground mt-2 text-sm">{t("form.severityHint")}</p>
      </fieldset>

      {record ? null : (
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
                className="h-11"
                onClick={() => setPhoto(null)}
              >
                {t("form.removePhoto")}
              </Button>
            </div>
          ) : (
            <label className="border-input bg-surface hover:bg-surface-muted has-focus-visible:outline-ring relative flex min-h-12 cursor-pointer items-center justify-center gap-2 self-start rounded-(--radius-button) border px-4 font-semibold has-focus-visible:outline-2">
              {photoState === "uploading" ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : null}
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

      <p className="text-muted-foreground text-sm">{t("form.emergency")}</p>

      <SubmitButton className="w-full sm:w-auto sm:self-start">{t("form.submit")}</SubmitButton>
    </ActionForm>
  );
}
