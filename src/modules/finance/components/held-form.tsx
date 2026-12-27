"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/form-controls";
import { saveHeld } from "../held-actions";
import { penceToInput } from "../money";
import { TYPED_KINDS, type MoneyHeld } from "../money-held";
import { PoundsInput } from "./cost-fields";

/** What a property holds at the end of a day, one box a kind. */
export function HeldForm({
  orgSlug,
  location,
  on,
  typed,
}: {
  orgSlug: string;
  location: string;
  on: string;
  typed: NonNullable<MoneyHeld["typed"]>;
}) {
  const t = useTranslations("finance.held.type");
  return (
    <ActionForm action={saveHeld}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={location} />
      <input type="hidden" name="on" value={on} />
      <div className="grid gap-4 sm:grid-cols-2">
        {TYPED_KINDS.map((kind) => {
          const value = penceToInput(typed[kind] ?? null);
          return (
            <div key={kind}>
              <input type="hidden" name={`was_${kind}`} value={value} />
              <Field id={`held-${kind}`} label={t(kind)}>
                <PoundsInput name={kind} defaultValue={value} />
              </Field>
            </div>
          );
        })}
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
