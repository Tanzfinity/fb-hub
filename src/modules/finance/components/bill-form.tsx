"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { formatPence } from "@/core/money";
import { saveBill, voidBill } from "../actions";
import type { Bill } from "../data";
import { penceToInput } from "../money";
import { WHOLE_BUSINESS } from "../schemas";
import { CostPlaceFields, MonthSelect, PoundsInput, type CostChoices } from "./cost-fields";

/** A new bill, or a saved one to change. */
export function BillForm({
  orgSlug,
  choices,
  bill,
  start = {},
  capexMinPence,
  cancel,
}: {
  orgSlug: string;
  choices: CostChoices;
  bill?: Bill;
  /** What a link to a new bill already knows. */
  start?: { place?: string; line?: string; month?: string };
  capexMinPence: number | null;
  cancel: React.ReactNode;
}) {
  const t = useTranslations("finance.costs.form");
  const tc = useTranslations("common");
  const [oneOff, setOneOff] = useState(bill?.one_off ?? false);
  const [seen] = useState(bill?.seen ?? "");
  const optional = tc("optional");
  return (
    <ActionForm action={saveBill} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={bill?.id ?? ""} />
      {/* The version this form was opened with, whatever is on the page by the time it is sent. */}
      <input type="hidden" name="seen" value={seen} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="bill-supplier" label={t("supplier")}>
          <Input
            name="supplier"
            required
            minLength={2}
            maxLength={120}
            defaultValue={bill?.supplier_name}
          />
        </Field>
        <Field id="bill-reference" label={t("reference")} optionalLabel={optional}>
          <Input name="reference" maxLength={80} defaultValue={bill?.reference ?? ""} />
        </Field>
        <Field id="bill-date" label={t("billDate")}>
          <Input type="date" name="billDate" required defaultValue={bill?.bill_date} />
        </Field>
        <Field id="bill-due" label={t("dueDate")} optionalLabel={optional}>
          <Input type="date" name="dueDate" defaultValue={bill?.due_date ?? ""} />
        </Field>
        <Field id="bill-net" label={t("net")} hint={t("netHint")}>
          <PoundsInput
            name="net"
            required
            defaultValue={bill ? penceToInput(bill.net_pence) : ""}
          />
        </Field>
        <Field id="bill-vat" label={t("vat")} hint={t("vatHint")} optionalLabel={optional}>
          <PoundsInput name="vat" defaultValue={bill ? penceToInput(bill.vat_pence) : ""} />
        </Field>
      </div>
      <CostPlaceFields
        choices={choices}
        place={bill ? (bill.location_id ?? WHOLE_BUSINESS) : start.place}
        company={bill?.company_id}
        line={bill?.line ?? start.line}
        area={bill?.area}
        people={bill?.people}
      />
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">{t("months")}</legend>
        <Field id="bill-from" label={t("from")}>
          <MonthSelect
            name="from"
            months={choices.months}
            value={bill?.from_month ?? start.month}
            empty={t("billMonth")}
          />
        </Field>
        <Field id="bill-to" label={t("to")} hint={t("monthsHint")}>
          <MonthSelect
            name="to"
            months={choices.months}
            value={bill && bill.to_month !== bill.from_month ? bill.to_month : null}
            empty={t("sameMonth")}
          />
        </Field>
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-semibold">{t("more")}</legend>
        <div className="grid gap-3 lg:grid-cols-3">
          <CheckboxTile
            name="credit"
            value="on"
            label={t("credit")}
            hint={t("creditHint")}
            defaultChecked={bill?.is_credit}
          />
          <CheckboxTile
            name="capital"
            value="on"
            label={t("capital")}
            hint={
              capexMinPence === null
                ? t("capitalHint")
                : `${t("capitalHint")} ${t("capitalLimit", { amount: formatPence(capexMinPence) })}`
            }
            defaultChecked={bill?.is_capital}
          />
          <div onChange={(e) => setOneOff((e.target as HTMLInputElement).checked)}>
            <CheckboxTile
              name="oneOff"
              value="on"
              label={t("oneOff")}
              hint={t("oneOffHint")}
              defaultChecked={bill?.one_off}
              className="h-full"
            />
          </div>
        </div>
        {oneOff ? (
          <Field id="bill-reason" label={t("reason")}>
            <Input
              name="reason"
              required
              minLength={2}
              maxLength={300}
              defaultValue={bill?.one_off_reason ?? ""}
            />
          </Field>
        ) : null}
      </fieldset>
      <Field id="bill-note" label={t("note")} optionalLabel={optional}>
        <Textarea
          name="note"
          maxLength={1000}
          defaultValue={bill?.note ?? ""}
          className="min-h-20"
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("saveBill")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

export function VoidBillForm({ orgSlug, id }: { orgSlug: string; id: string }) {
  const t = useTranslations("finance.costs.void");
  return (
    <ActionForm action={voidBill}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <p className="text-muted-foreground">{t("hint")}</p>
      <Field id="void-reason" label={t("reason")}>
        <Input name="reason" required minLength={2} maxLength={300} />
      </Field>
      <SubmitButton variant="destructive" className="self-start">
        {t("action")}
      </SubmitButton>
    </ActionForm>
  );
}
