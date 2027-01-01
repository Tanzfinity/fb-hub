"use client";

import { tellStuck } from "@/lib/stuck";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { saveBill, voidBill } from "../actions";
import type { PageFile } from "../bill-pages";
import type { Bill } from "../data";
import type { Joins } from "../bill-load";
import { penceToInput } from "../money";
import { WHOLE_BUSINESS } from "../schemas";
import { JoinChoices, joinFields } from "./bill-join";
import { BillPages, uploadPage } from "./bill-pages-field";
import { CostPlaceFields, MonthSelect, PoundsInput, type CostChoices } from "./cost-fields";

/** A new bill, or a saved one to change. */
export function BillForm({
  orgSlug,
  choices,
  bill,
  start = {},
  capexMinPence,
  photo,
  uploader,
  joins,
  chosen,
  cancel,
}: {
  orgSlug: string;
  choices: CostChoices;
  bill?: Bill;
  /** What a link to a new bill already knows. */
  start?: { place?: string; line?: string; month?: string; supplier?: string; credit?: boolean };
  capexMinPence: number | null;
  /** The photo it is typed in from. */
  photo?: string;
  /** Who adds pages here, when somebody can. */
  uploader?: { orgId: string; userId: string };
  /** For a new bill: the deliveries, repairs and credits it can be for. */
  joins?: Joins;
  /** Ticked to start with: a delivery or a credit. */
  chosen?: string[];
  cancel: React.ReactNode;
}) {
  const t = useTranslations("finance.costs.form");
  const tc = useTranslations("common");
  const tb = useTranslations("finance.bills");
  const [oneOff, setOneOff] = useState(bill?.one_off ?? false);
  const [seen] = useState(bill?.seen ?? "");
  const [same, setSame] = useState<string | null>(null);
  const [pages, setPages] = useState<PageFile[]>([]);
  // A page that is up is not sent again when the bill has to be corrected.
  const sent = useRef(new Map<PageFile, string>());
  const optional = tc("optional");
  const only = choices.places.length === 1 ? choices.places[0].value : "";
  const [of, setOf] = useState({
    supplier: start.supplier ?? "",
    place: start.place ?? only,
    line: start.line ?? "",
    credit: start.credit ?? false,
  });
  const suppliers = [...new Set(joins?.deliveries.flatMap((d) => d.supplier ?? []))];

  async function save(state: ActionResult, fd: FormData): Promise<ActionResult> {
    if (uploader && pages.length) {
      try {
        for (const page of pages) {
          if (sent.current.has(page)) continue;
          const path = await uploadPage(uploader.orgId, uploader.userId, page);
          if (!path) return { status: "error", message: tb("send.pageRefused") };
          sent.current.set(page, path);
        }
      } catch (error) {
        if (tellStuck(error)) throw error; // the form says it: signed out, or somebody else signed in
        return { status: "error", message: tb("pages.noSignal") };
      }
      fd.set("pages", JSON.stringify(pages.map((p) => sent.current.get(p))));
    }
    joinFields(fd);
    const result = await saveBill(state, fd);
    const asks = result?.data === "same" ? (result.message ?? "") : null;
    setSame(asks);
    // Beside the buttons, where it is answered, and not as an error at the top.
    return asks === null ? result : { ...result, message: undefined };
  }

  return (
    <ActionForm action={save} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={bill?.id ?? ""} />
      {/* The version this form was opened with, whatever is on the page by the time it is sent. */}
      <input type="hidden" name="seen" value={seen} />
      {photo ? <input type="hidden" name="photo" value={photo} /> : null}
      {/* What it can be for follows from these answers. */}
      <div
        className="contents"
        onChange={(e) => {
          if (!joins) return;
          const said = new FormData(e.currentTarget.closest("form")!);
          setOf({
            supplier: String(said.get("supplier") ?? ""),
            place: String(said.get("locationId") ?? ""),
            line: String(said.get("line") ?? ""),
            credit: said.has("credit"),
          });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="bill-supplier" label={t("supplier")}>
            <Input
              name="supplier"
              required
              minLength={2}
              maxLength={120}
              list={suppliers.length ? "bill-suppliers" : undefined}
              defaultValue={bill?.supplier_name ?? start.supplier}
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
          area={bill?.area ?? (start.line?.startsWith("stock_") ? "food_drink" : undefined)}
          people={bill?.people}
        />
        {suppliers.length ? (
          <datalist id="bill-suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        ) : null}
        {joins ? <JoinChoices joins={joins} of={of} chosen={chosen} /> : null}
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
              defaultChecked={bill?.is_credit ?? start.credit}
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
      </div>
      <Field id="bill-note" label={t("note")} optionalLabel={optional}>
        <Textarea
          name="note"
          maxLength={1000}
          defaultValue={bill?.note ?? ""}
          className="min-h-20"
        />
      </Field>
      {uploader ? (
        <BillPages
          pages={pages}
          onChange={setPages}
          title={tb(photo || bill ? "pages.more" : "pages.title")}
        />
      ) : null}
      {same === null ? (
        <div className="flex flex-wrap gap-3">
          <SubmitButton>{t("saveBill")}</SubmitButton>
          {cancel}
        </div>
      ) : (
        <>
          <Alert tone="warning">{same}</Alert>
          <input type="hidden" name="sameOk" value="on" />
          <div className="flex flex-wrap gap-3">
            <SubmitButton>{tb("same.yes")}</SubmitButton>
            {/* Checking means changing something: then it asks again when it still looks the same. */}
            <Button type="button" variant="secondary" size="lg" onClick={() => setSame(null)}>
              {tb("same.no")}
            </Button>
          </div>
        </>
      )}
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
