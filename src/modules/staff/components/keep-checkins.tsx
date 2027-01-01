"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { setNewStarterKeepMonths } from "../new-starter-actions";
import { KEEP_MONTHS } from "../new-starters";

/** How long check-ins are kept. A shorter time deletes older ones, so it has to be confirmed, as in HR set-up. */
export function KeepCheckins({ orgSlug, months }: { orgSlug: string; months: number }) {
  const t = useTranslations("staff.newStarters.keep");
  const [chosen, setChosen] = useState(months);
  return (
    <ActionForm action={setNewStarterKeepMonths} className="max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="now" value={months} />
      <Field id="ns-keep" label={t("label")} hint={t("hint")}>
        <Select name="months" value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
          {/* Another time can come from HR set-up, before HR & Payroll was switched off. */}
          {[...new Set([...KEEP_MONTHS, months])]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {t("months", { months: m })}
              </option>
            ))}
        </Select>
      </Field>
      {chosen < months ? (
        <>
          <Alert tone="warning">{t("shorter")}</Alert>
          <CheckboxTile name="understood" value="on" label={t("understood")} />
        </>
      ) : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}
