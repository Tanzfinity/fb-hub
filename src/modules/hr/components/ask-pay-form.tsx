"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { askPay } from "../pay-request-actions";

/** Asks for a bonus or a new rate. Somebody else decides; pressing twice asks once. */
export function AskPayForm({
  orgSlug,
  kind,
  people,
  membershipId,
  today,
}: {
  orgSlug: string;
  kind: "bonus" | "rate";
  people?: { id: string; name: string }[];
  /** On a person's own page: already chosen. */
  membershipId?: string;
  today: string;
}) {
  const t = useTranslations("hr.payBands");
  const id = `ask-${kind}`;
  return (
    <ActionForm action={askPay} className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="kind" value={kind} />
      <ClientIdField />
      {membershipId ? <input type="hidden" name="membershipId" value={membershipId} /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {membershipId ? null : (
          <Field id={`${id}-person`} label={t("person")}>
            <Select name="membershipId" required defaultValue="">
              <option value="">{t("choose")}</option>
              {(people ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {kind === "rate" ? (
          <Field id={`${id}-type`} label={t("payType")}>
            <Select name="payType" defaultValue="hourly">
              <option value="hourly">{t("hourly")}</option>
              <option value="salary">{t("salary")}</option>
            </Select>
          </Field>
        ) : null}
        <Field
          id={`${id}-amount`}
          label={kind === "bonus" ? t("amount") : t("newRate")}
          hint={kind === "bonus" ? t("amountHint") : undefined}
        >
          <Input name="amount" inputMode="decimal" required maxLength={15} />
        </Field>
        <Field id={`${id}-from`} label={kind === "bonus" ? t("from") : t("starts")}>
          <Input type="date" name="from" required defaultValue={today} />
        </Field>
        <Field id={`${id}-reason`} label={t("reason")} hint={t("reasonHint")}>
          <Input name="reason" required minLength={3} maxLength={300} />
        </Field>
      </div>
      <SubmitButton className="self-start max-md:w-full">{t("ask")}</SubmitButton>
    </ActionForm>
  );
}
