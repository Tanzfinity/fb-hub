"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field } from "@/components/ui/form-controls";
import { saveFoodSplit, saveStockValues } from "../gross-actions";
import type { StockLineKey } from "../gross-profit";
import { penceToInput } from "../money";
import { PoundsInput } from "./cost-fields";

type At = { orgSlug: string; location: string; month: string };
export type StockEnd = {
  at: "start" | "end";
  /** "31/10/2026" */
  day: string;
  values: { line: StockLineKey; pence: number | null }[];
};

const Hidden = ({ orgSlug, location, month }: At) => (
  <>
    <input type="hidden" name="orgSlug" value={orgSlug} />
    <input type="hidden" name="locationId" value={location} />
    <input type="hidden" name="month" value={month} />
  </>
);

/** What the stock was worth at both ends of the month. */
export function StockValuesForm({ ends, ...at }: At & { ends: StockEnd[] }) {
  const t = useTranslations("finance.gross.type");
  return (
    <ActionForm action={saveStockValues}>
      <Hidden {...at} />
      {ends.map((e) => (
        <fieldset key={e.at} className="flex min-w-0 flex-col gap-3">
          <legend className="mb-3 font-semibold">{t(e.at, { day: e.day })}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {e.values.map(({ line, pence }) => (
              <div key={line}>
                <input
                  type="hidden"
                  name={`was_${e.at}_${line}`}
                  value={pence === null ? "" : penceToInput(pence)}
                />
                <Field id={`${e.at}-${line}`} label={t(line)}>
                  <PoundsInput
                    name={`${e.at}_${line}`}
                    defaultValue={pence === null ? "" : penceToInput(pence)}
                  />
                </Field>
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

/** How much of the food and drink sales was food. */
export function FoodSplitForm({ total, food, ...at }: At & { total: number; food: number | null }) {
  const t = useTranslations("finance.gross.split");
  return (
    <ActionForm action={saveFoodSplit}>
      <Hidden {...at} />
      <input type="hidden" name="total" value={penceToInput(total)} />
      <div className="max-w-sm">
        <Field id="food-sales" label={t("food")}>
          <PoundsInput name="food" defaultValue={food === null ? "" : penceToInput(food)} />
        </Field>
      </div>
      <SubmitButton variant="secondary" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}
