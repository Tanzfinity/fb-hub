"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/form-controls";
import { savePaymentsFrom } from "../actions";
import { MonthSelect } from "./cost-fields";

/** From which month the business records which bills are paid. */
export function PaymentsFromForm({
  orgSlug,
  from,
  months,
}: {
  orgSlug: string;
  from: string | null;
  months: string[];
}) {
  const t = useTranslations("finance.setup");
  return (
    <ActionForm action={savePaymentsFrom}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="max-w-sm">
        <Field id="payments-from" label={t("payments.from")} hint={t("payments.fromHint")}>
          <MonthSelect
            name="paymentsFrom"
            months={months}
            value={from}
            empty={t("payments.notRecorded")}
          />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
