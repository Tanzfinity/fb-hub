"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { endRegularCost, saveRegularCost } from "../actions";
import type { RegularCost } from "../data";
import { penceToInput } from "../money";
import { addMonths, formatMonth } from "../months";
import { WHOLE_BUSINESS } from "../schemas";
import { CostPlaceFields, MonthSelect, PoundsInput, type CostChoices } from "./cost-fields";

/** A new monthly cost, or a change to one from a month on: the months before keep the old amount. */
export function RegularCostForm({
  orgSlug,
  choices,
  cost,
  start = {},
  month,
  cancel,
}: {
  orgSlug: string;
  choices: CostChoices;
  cost?: RegularCost;
  start?: {
    place?: string;
    line?: string;
    /** The month the property closed. */
    last?: string;
  };
  /** The month to start with. */
  month: string;
  cancel: React.ReactNode;
}) {
  const t = useTranslations("finance.costs");
  return (
    <ActionForm action={saveRegularCost} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={cost?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="regular-name" label={t("costForm.name")} hint={t("costForm.nameHint")}>
          <Input name="name" required minLength={2} maxLength={120} defaultValue={cost?.name} />
        </Field>
        <Field id="regular-net" label={t("costForm.net")} hint={t("form.netHint")}>
          <PoundsInput
            name="net"
            required
            defaultValue={cost ? penceToInput(cost.net_pence) : ""}
          />
        </Field>
      </div>
      <CostPlaceFields
        choices={choices}
        place={cost ? (cost.location_id ?? WHOLE_BUSINESS) : start.place}
        company={cost?.company_id}
        line={cost?.line ?? start.line}
        area={cost?.area}
        people={cost?.people}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="regular-from"
          label={t(cost ? "costForm.changeFrom" : "costForm.from")}
          hint={cost ? t("costForm.changeHint") : undefined}
        >
          <MonthSelect
            name="from"
            required
            months={choices.months}
            value={cost && cost.from_month > month ? cost.from_month : month}
          />
        </Field>
        <Field id="regular-to" label={t("costForm.to")}>
          <MonthSelect
            name="to"
            months={choices.months}
            value={cost?.to_month ?? start.last}
            empty={t("costForm.noEnd")}
          />
        </Field>
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("form.saveCost")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

export function EndCostForm({
  orgSlug,
  cost,
  month,
  months,
}: {
  orgSlug: string;
  cost: RegularCost;
  month: string;
  months: string[];
}) {
  const t = useTranslations("finance.costs.end");
  const last = months.filter((m) => m >= cost.from_month);
  const first = cost.to_month ?? (month >= cost.from_month ? month : cost.from_month);
  return (
    <ActionForm action={endRegularCost}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={cost.id} />
      <Field id={`end-${cost.id}`} label={t("last")}>
        <Select name="lastMonth" required defaultValue={last.includes(first) ? first : last[0]}>
          {last.map((m) => (
            <option key={m} value={m}>
              {formatMonth(m)}
            </option>
          ))}
          <option value={addMonths(cost.from_month, -1)}>{t("never")}</option>
        </Select>
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("action")}
      </SubmitButton>
    </ActionForm>
  );
}
