"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input } from "@/components/ui/form-controls";
import { setPhotoAside, takePhotoBack } from "../bill-photo-actions";

/** "This is not a bill", with why: whoever sent it reads the reason. */
export function PutAsideForm({ orgSlug, photo }: { orgSlug: string; photo: string }) {
  const t = useTranslations("finance.bills.photos");
  return (
    <ActionForm action={setPhotoAside}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="photo" value={photo} />
      <Field id={`aside-${photo}`} label={t("why")} hint={t("whyHint")}>
        <Input name="reason" required minLength={2} maxLength={300} />
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("putAside")}
      </SubmitButton>
    </ActionForm>
  );
}

export function TakeBackForm({ orgSlug, photo }: { orgSlug: string; photo: string }) {
  const t = useTranslations("finance.bills.photos");
  return (
    <ActionForm action={takePhotoBack}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="photo" value={photo} />
      <SubmitButton variant="secondary" className="self-start">
        {t("takeBack")}
      </SubmitButton>
    </ActionForm>
  );
}
