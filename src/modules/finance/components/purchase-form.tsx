"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { parsePounds, penceToInput } from "../money";
import { savePurchase } from "../purchase-actions";
import type { BudgetedPurchase, PurchaseDetail } from "../purchase-load";
import {
  capexOrRepair,
  needsPayback,
  PURCHASE_KINDS,
  REPAIR_QUESTIONS,
  type PurchaseKind,
  type RepairAnswers,
} from "../purchases";
import { WHOLE_BUSINESS } from "../schemas";
import { AREAS } from "../statement";
import { MonthSelect, PoundsInput } from "./cost-fields";
import { Payback } from "./payback";

export type PurchaseChoices = {
  places: { value: string; label: string }[];
  months: string[];
  items: BudgetedPurchase[];
  people: { id: string; name: string }[];
};
type Start = Partial<
  Pick<PurchaseDetail, "name" | "area" | "planned_month" | "cost_pence" | "budget_item_id">
> & { place?: string };

const typed = (v: string) => {
  const p = parsePounds(v);
  return p.ok ? p.pence : null;
};
const inYears = (months: number | null | undefined) =>
  months ? String(Number((months / 12).toFixed(2))) : "";

/** A purchase before it is sent for approval: what it is, why, what it costs and whether it is worth it. */
export function PurchaseForm({
  orgSlug,
  choices,
  saved,
  start = {},
  cancel,
}: {
  orgSlug: string;
  choices: PurchaseChoices;
  saved?: PurchaseDetail;
  start?: Start;
  cancel: React.ReactNode;
}) {
  const t = useTranslations("finance.capex.form");
  const tc = useTranslations("finance.capex");
  const tf = useTranslations("finance");
  const from = saved ?? start;
  const [place, setPlace] = useState(
    saved
      ? (saved.location_id ?? WHOLE_BUSINESS)
      : (start.place ?? (choices.places.length === 1 ? choices.places[0].value : "")),
  );
  const [kind, setKind] = useState<PurchaseKind | "">(saved?.kind ?? "");
  const [cost, setCost] = useState(from.cost_pence ? penceToInput(from.cost_pence) : "");
  const [yearly, setYearly] = useState(
    saved?.yearly_benefit_pence ? penceToInput(saved.yearly_benefit_pence) : "",
  );
  const [years, setYears] = useState(inYears(saved?.life_months));
  const items = choices.items.filter(
    (i) =>
      (i.location_id === null || i.location_id === place) &&
      (!i.purchase_id || i.purchase_id === saved?.id || i.id === from.budget_item_id),
  );
  const money = { cost: typed(cost), yearly: typed(yearly) };
  const life = Number(years) > 0 ? Math.round(Number(years) * 12) : null;
  return (
    <ActionForm action={savePurchase} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {saved ? (
        <>
          <input type="hidden" name="id" value={saved.id} />
          <input type="hidden" name="seen" value={saved.revision} />
        </>
      ) : null}
      <TintBox heading="h2" tone="mauve" title={t("what")}>
        <BoxBody>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="purchase-name" label={t("name")}>
              <Input name="name" required minLength={2} maxLength={120} defaultValue={from.name} />
            </Field>
            <Field id="purchase-place" label={t("property")}>
              <Select
                name="locationId"
                required
                value={place}
                onChange={(e) => setPlace(e.target.value)}
              >
                <option value="">{t("choose")}</option>
                {choices.places.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="purchase-area" label={t("area")}>
              <Select name="area" defaultValue={from.area ?? "shared"}>
                {AREAS.map((a) => (
                  <option key={a} value={a}>
                    {tf(`areas.${a}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="purchase-budget" label={t("budgetItem")} hint={t("budgetItemHint")}>
              <Select
                key={place}
                name="budgetItem"
                defaultValue={
                  (
                    items.find((i) => i.id === from.budget_item_id) ??
                    // A budget that was replaced has the same line under another id.
                    items.find((i) => saved && i.purchase_id === saved.id)
                  )?.id ?? ""
                }
              >
                <option value="">{t("notInBudget")}</option>
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}, {formatPence(i.amount_pence)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="purchase-month" label={t("plannedMonth")}>
              <MonthSelect
                name="plannedMonth"
                required
                months={choices.months}
                value={from.planned_month}
                empty={t("choose")}
              />
            </Field>
            <Field id="purchase-needed" label={t("neededBy")}>
              <Input type="date" name="neededBy" defaultValue={saved?.needed_by ?? ""} />
            </Field>
            <Field id="purchase-cost" label={t("cost")}>
              <PoundsInput
                name="cost"
                required
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </Field>
            <Field id="purchase-vat" label={t("vat")}>
              <PoundsInput name="vat" defaultValue={penceToInput(saved?.vat_pence ?? null)} />
            </Field>
            <Field id="purchase-extra" label={t("contingency")} hint={t("contingencyHint")}>
              <PoundsInput
                name="contingency"
                defaultValue={saved?.contingency_pence ? penceToInput(saved.contingency_pence) : ""}
              />
            </Field>
            <Field id="purchase-life" label={t("life")} hint={t("lifeHint")}>
              <Input
                name="lifeYears"
                inputMode="decimal"
                autoComplete="off"
                maxLength={5}
                value={years}
                onChange={(e) => setYears(e.target.value)}
              />
            </Field>
          </div>
        </BoxBody>
      </TintBox>
      <TintBox heading="h2" tone="peach" title={t("why")}>
        <BoxBody>
          <div className="max-w-md">
            <Field id="purchase-kind" label={t("kind")} hint={t("kindHint")}>
              <Select
                name="kind"
                required
                value={kind}
                onChange={(e) => setKind(e.target.value as PurchaseKind)}
              >
                <option value="">{t("choose")}</option>
                {PURCHASE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {tc(`kinds.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field id="purchase-reason" label={t("reason")}>
            <Textarea name="reason" rows={3} maxLength={1000} defaultValue={saved?.reason ?? ""} />
          </Field>
          {kind && needsPayback(kind) ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="purchase-yearly" label={t("yearly")} hint={t("yearlyHint")}>
                <PoundsInput
                  name="yearly"
                  value={yearly}
                  onChange={(e) => setYearly(e.target.value)}
                />
              </Field>
              <Field id="purchase-today" label={t("today")} hint={t("todayHint")}>
                <PoundsInput name="today" defaultValue={penceToInput(saved?.today_pence ?? null)} />
              </Field>
              <div className="sm:col-span-2">
                <Field id="purchase-how" label={t("benefitHow")}>
                  <Textarea
                    name="benefitHow"
                    rows={2}
                    maxLength={500}
                    defaultValue={saved?.benefit_how ?? ""}
                  />
                </Field>
              </div>
              <Field id="purchase-look" label={t("lookBackBy")} hint={t("lookBackHint")}>
                <Select name="lookBackBy" defaultValue={saved?.look_back_by ?? ""}>
                  <option value="">{t("nobody")}</option>
                  {choices.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
        </BoxBody>
        {kind && needsPayback(kind) && money.cost && money.yearly ? (
          <Payback cost={money.cost} yearly={money.yearly} lifeMonths={life} />
        ) : null}
      </TintBox>
      <Quotes saved={saved?.quotes ?? []} />
      <Repair answers={saved?.repair_answers ?? null} reason={saved?.repair_choice_reason ?? ""} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("save")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

type Quote = { supplier: string; amount: string; note: string };
const EMPTY: Quote = { supplier: "", amount: "", note: "" };

function Quotes({ saved }: { saved: PurchaseDetail["quotes"] }) {
  const t = useTranslations("finance.capex.form");
  const [list, setList] = useState<Quote[]>(
    saved.length
      ? saved.map((q) => ({
          supplier: q.supplier_name,
          amount: penceToInput(q.net_pence),
          note: q.note ?? "",
        }))
      : [EMPTY],
  );
  const [chosen, setChosen] = useState(saved.findIndex((q) => q.chosen));
  const change = (i: number, to: Partial<Quote>) =>
    setList(list.map((q, n) => (n === i ? { ...q, ...to } : q)));
  return (
    <TintBox heading="h2" tone="cream" title={t("prices")}>
      <BoxBody>
        <input
          type="hidden"
          name="quotes"
          value={JSON.stringify(list.map((q, i) => ({ ...q, chosen: i === chosen })))}
        />
        {list.map((q, i) => (
          <fieldset key={i} className="grid gap-4 sm:grid-cols-[1.4fr_1fr_2fr]">
            <legend className="mb-2 font-bold">{t("quote", { n: i + 1 })}</legend>
            <Field id={`quote-supplier-${i}`} label={t("supplier")}>
              <Input
                maxLength={120}
                value={q.supplier}
                onChange={(e) => change(i, { supplier: e.target.value })}
              />
            </Field>
            <Field id={`quote-amount-${i}`} label={t("amount")}>
              <PoundsInput
                value={q.amount}
                onChange={(e) => change(i, { amount: e.target.value })}
              />
            </Field>
            <Field id={`quote-note-${i}`} label={t("note")}>
              <Input
                maxLength={300}
                value={q.note}
                onChange={(e) => change(i, { note: e.target.value })}
              />
            </Field>
          </fieldset>
        ))}
        {list.length < 10 ? (
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            onClick={() => setList([...list, EMPTY])}
          >
            {t("addQuote")}
          </Button>
        ) : null}
        <div className="max-w-md">
          <Field id="quote-chosen" label={t("chosen")}>
            <Select value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
              <option value={-1}>{t("noChoice")}</option>
              {list.map((q, i) => (
                <option key={i} value={i}>
                  {q.supplier || t("quote", { n: i + 1 })}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </BoxBody>
    </TintBox>
  );
}

type Said = Partial<RepairAnswers>;
function Repair({ answers, reason }: { answers: RepairAnswers | null; reason: string }) {
  const t = useTranslations("finance.capex");
  const [said, setSaid] = useState<Said>(answers ?? {});
  const all = REPAIR_QUESTIONS.every((q) => said[q] !== undefined);
  return (
    <TintBox heading="h2" tone="mauve" title={t("form.repair")}>
      <BoxBody>
        <p>{t("form.repairHint")}</p>
        <div className="grid items-end gap-4 sm:grid-cols-2">
          {REPAIR_QUESTIONS.map((q) => (
            <Field key={q} id={`repair-${q}`} label={t(`questions.${q}`)}>
              <Select
                name={q}
                value={said[q] === undefined ? "" : said[q] ? "yes" : "no"}
                onChange={(e) =>
                  setSaid({
                    ...said,
                    [q]: e.target.value === "" ? undefined : e.target.value === "yes",
                  })
                }
              >
                <option value="">{t("form.unanswered")}</option>
                <option value="yes">{t("form.yes")}</option>
                <option value="no">{t("form.no")}</option>
              </Select>
            </Field>
          ))}
        </div>
        <div aria-live="polite">
          {all ? (
            <Alert tone="info">
              {t("suggest.title")}{" "}
              <strong>{t(`suggest.${capexOrRepair(said as RepairAnswers) ?? "none"}`)}</strong>
            </Alert>
          ) : null}
        </div>
        <Field id="repair-reason" label={t("form.repairReason")}>
          <Textarea name="repairReason" rows={2} maxLength={500} defaultValue={reason} />
        </Field>
      </BoxBody>
    </TintBox>
  );
}
