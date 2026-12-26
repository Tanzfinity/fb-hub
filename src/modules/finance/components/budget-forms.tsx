"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select } from "@/components/ui/form-controls";
import {
  askBudgetPart,
  budgetToRota,
  deleteBudget,
  importBudget,
  moveBudget,
  readyBudgetPart,
  saveBudgetAssumptions,
  saveBudgetPurchase,
  startBudget,
} from "../budget-actions";
import { BUDGET_PARTS, STARTS, yearName, type Purchase, type Start } from "../budget";
import { bpToInput, penceToInput } from "../money";
import { formatMonth } from "../months";
import { WHOLE_BUSINESS } from "../schemas";
import { AREAS, type Area } from "../statement";

type On = { orgSlug: string; id: string };
const Hidden = ({ orgSlug, id }: On) => (
  <>
    <input type="hidden" name="orgSlug" value={orgSlug} />
    <input type="hidden" name="id" value={id} />
  </>
);

export function StartBudgetForm({
  orgSlug,
  places,
  years,
  year,
  budgets,
  seesPay,
}: {
  orgSlug: string;
  /** Properties, and the whole business for somebody who covers it. */
  places: { value: string; label: string }[];
  /** First months. */
  years: string[];
  year: string;
  budgets: { id: string; label: string }[];
  seesPay: boolean;
}) {
  const t = useTranslations("finance.budgets");
  const [place, setPlace] = useState(places[0].value);
  const [first, setFirst] = useState(year);
  const [from, setFrom] = useState<Start>("year_before");
  const [name, setName] = useState<string | null>(null);
  const starts = STARTS.filter(
    (s) =>
      (s !== "properties" || place === WHOLE_BUSINESS) && (s !== "budget" || budgets.length > 0),
  );
  const chosen = starts.includes(from) ? from : "year_before";
  return (
    <ActionForm action={startBudget}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="year" value={first.slice(0, 4)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="budget-place" label={t("start.place")}>
          <Select name="locationId" value={place} onChange={(e) => setPlace(e.target.value)}>
            {places.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="budget-year" label={t("start.year")}>
          <Select value={first} onChange={(e) => setFirst(e.target.value)}>
            {years.map((y) => (
              <option key={y} value={y}>
                {yearName(y)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="budget-from" label={t("start.from")} hint={t("start.hint")}>
          <Select name="from" value={chosen} onChange={(e) => setFrom(e.target.value as Start)}>
            {starts.map((s) => (
              <option key={s} value={s}>
                {t(`start.froms.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="budget-name" label={t("start.name")}>
          <Input
            name="name"
            required
            maxLength={80}
            autoComplete="off"
            value={name ?? t("budgetName", { year: yearName(first) })}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {chosen === "budget" ? (
          <>
            <Field id="budget-source" label={t("start.budget")}>
              <Select name="budgetId" defaultValue={budgets[0].id}>
                {budgets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="budget-reason" label={t("start.reason")} hint={t("start.reasonHint")}>
              <Input name="reason" maxLength={300} autoComplete="off" />
            </Field>
          </>
        ) : null}
      </div>
      {seesPay ? null : (
        <p className="text-muted-foreground max-w-3xl text-sm">{t("start.payNote")}</p>
      )}
      <SubmitButton className="self-start">{t("start.button")}</SubmitButton>
    </ActionForm>
  );
}

export function NewVersionForm({
  orgSlug,
  id,
  place,
  year,
  name,
  reason,
}: On & { place: string; year: string; name: string; reason: boolean }) {
  const t = useTranslations("finance.budgets.start");
  return (
    <ActionForm action={startBudget}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="budgetId" value={id} />
      <input type="hidden" name="locationId" value={place} />
      <input type="hidden" name="year" value={year.slice(0, 4)} />
      <input type="hidden" name="from" value="budget" />
      <input type="hidden" name="name" value={name} />
      {reason ? (
        <div className="max-w-xl">
          <Field id="version-reason" label={t("reason")}>
            <Input name="reason" required minLength={2} maxLength={300} autoComplete="off" />
          </Field>
        </div>
      ) : null}
      <SubmitButton variant="secondary" className="self-start">
        {t("versionButton")}
      </SubmitButton>
    </ActionForm>
  );
}

export type RiseValue = { bp: number; month: string } | null;
export function AssumptionsForm({
  months,
  name,
  seen,
  rises,
  people,
  seesPay,
  ...on
}: On & {
  months: string[];
  name: string;
  seen: number;
  rises: { pay_rise: RiseValue; price_rise: RiseValue; energy_rise: RiseValue };
  people: number | null;
  seesPay: boolean;
}) {
  const t = useTranslations("finance.budgets.assumes");
  const hints = {
    price_rise: "priceHint",
    energy_rise: "energyHint",
    pay_rise: "payHint",
  } as const;
  return (
    <ActionForm action={saveBudgetAssumptions}>
      <Hidden {...on} />
      <input type="hidden" name="seen" value={seen} />
      <Field id="assume-name" label={t("name")}>
        <Input name="name" required maxLength={80} defaultValue={name} autoComplete="off" />
      </Field>
      {(["price_rise", "energy_rise", ...(seesPay ? (["pay_rise"] as const) : [])] as const).map(
        (key) => (
          <fieldset key={key} className="flex flex-col gap-2">
            <legend className="mb-2 font-semibold">{t(key)}</legend>
            <p className="text-muted-foreground text-sm">{t(hints[key])}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field id={`assume-${key}`} label={t("rise")}>
                <Input
                  name={key}
                  defaultValue={bpToInput(rises[key]?.bp ?? null)}
                  inputMode="decimal"
                  autoComplete="off"
                />
              </Field>
              <Field id={`assume-${key}-from`} label={t("riseFrom")}>
                <Select name={`${key}_from`} defaultValue={rises[key]?.month ?? months[0]}>
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {formatMonth(m)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </fieldset>
        ),
      )}
      {seesPay ? (
        <Field id="assume-people" label={t("people")} hint={t("peopleHint")}>
          <Input name="people" defaultValue={people ?? ""} inputMode="numeric" autoComplete="off" />
        </Field>
      ) : null}
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function AskPartForm({
  people,
  ...on
}: On & {
  people: {
    area: Area;
    department_id: string;
    department: string;
    user_id: string;
    person: string;
  }[];
}) {
  const t = useTranslations("finance.budgets.parts");
  const tf = useTranslations("finance");
  return (
    <ActionForm action={askBudgetPart}>
      <Hidden {...on} />
      <Field id="part-who" label={t("person")} hint={t("personHint")}>
        <Select name="who" required>
          {BUDGET_PARTS.filter((a) => people.some((p) => p.area === a)).map((a) => (
            <optgroup key={a} label={tf(`areas.${a}`)}>
              {people
                .filter((p) => p.area === a)
                .map((p) => (
                  <option
                    key={`${p.department_id}${p.user_id}`}
                    value={`${a}|${p.department_id}|${p.user_id}`}
                  >
                    {`${tf(`areas.${a}`)}: ${t("who", { department: p.department, person: p.person })}`}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("askButton")}
      </SubmitButton>
    </ActionForm>
  );
}

export function StopAskingForm({ area, ...on }: On & { area: Area }) {
  const t = useTranslations("finance.budgets.parts");
  return (
    <ActionForm action={askBudgetPart}>
      <Hidden {...on} />
      <input type="hidden" name="who" value={area} />
      <SubmitButton variant="secondary" className="self-start">
        {t("remove")}
      </SubmitButton>
    </ActionForm>
  );
}

export function ReadyForm({
  area,
  ready,
  mine,
  seen,
  ...on
}: On & { area: Area; ready: boolean; mine: boolean; seen: number | null }) {
  const t = useTranslations("finance.budgets.parts");
  return (
    <ActionForm action={readyBudgetPart}>
      <Hidden {...on} />
      <input type="hidden" name="area" value={area} />
      <input type="hidden" name="ready" value={ready ? "" : "1"} />
      <input type="hidden" name="seen" value={seen ?? ""} />
      <SubmitButton variant={ready || !mine ? "secondary" : undefined} className="self-start">
        {t(ready ? "reopen" : mine ? "mark" : "markFor")}
      </SubmitButton>
    </ActionForm>
  );
}

export function PurchaseForm({ months, item, ...on }: On & { months: string[]; item?: Purchase }) {
  const t = useTranslations("finance.budgets.purchases");
  const tf = useTranslations("finance");
  const key = item?.id ?? "new";
  return (
    <>
      <ActionForm action={saveBudgetPurchase}>
        <Hidden {...on} />
        <input type="hidden" name="item" value={item?.id ?? ""} />
        <Field id={`buy-name-${key}`} label={t("name")}>
          <Input
            name="name"
            required
            maxLength={120}
            defaultValue={item?.name}
            autoComplete="off"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id={`buy-month-${key}`} label={t("month")}>
            <Select name="month" defaultValue={item?.month ?? months[0]}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonth(m)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`buy-area-${key}`} label={t("area")}>
            <Select name="area" defaultValue={item?.area ?? "shared"}>
              {AREAS.map((a) => (
                <option key={a} value={a}>
                  {tf(`areas.${a}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id={`buy-amount-${key}`} label={t("amount")}>
          <Input
            name="amount"
            required
            inputMode="decimal"
            autoComplete="off"
            defaultValue={item ? penceToInput(item.amount_pence) : ""}
          />
        </Field>
        <SubmitButton variant="secondary" className="self-start">
          {t("save")}
        </SubmitButton>
      </ActionForm>
      {item ? (
        <ActionForm action={saveBudgetPurchase}>
          <Hidden {...on} />
          <input type="hidden" name="item" value={item.id} />
          <input type="hidden" name="remove" value="1" />
          <SubmitButton variant="secondary" className="self-start">
            {t("remove")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </>
  );
}

export function MoveForm({
  to,
  seen,
  confirm = [],
  reason,
  ...on
}: On & {
  /** The revision that the page shows. */
  seen: number;
  to: "send" | "takeBack" | "return" | "approve";
  /** What the person approving has to confirm about it. */
  confirm?: ("alone" | "changed" | "unseen")[];
  /** Asks for a reason, under these words. */
  reason?: "returnReason" | "replaceReason";
}) {
  const t = useTranslations("finance.budgets.move");
  return (
    <ActionForm action={moveBudget}>
      <Hidden {...on} />
      <input type="hidden" name="to" value={to} />
      <input type="hidden" name="seen" value={seen} />
      {confirm.length ? (
        <>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {confirm.map((c) => (
              <li key={c}>{t(c)}</li>
            ))}
          </ul>
          <CheckboxTile name="confirm" value="1" label={t("confirm")} className="self-start" />
        </>
      ) : null}
      {reason ? (
        <div className="max-w-xl">
          <Field id={`move-${to}-reason`} label={t(reason)}>
            <Input name="reason" required minLength={2} maxLength={300} autoComplete="off" />
          </Field>
        </div>
      ) : null}
      <SubmitButton
        variant={to === "return" || to === "takeBack" ? "secondary" : undefined}
        className="self-start"
      >
        {t(to)}
      </SubmitButton>
    </ActionForm>
  );
}

export function DeleteBudgetForm({ seen, ...on }: On & { seen: number }) {
  const t = useTranslations("finance.budgets.move");
  return (
    <ActionForm action={deleteBudget}>
      <Hidden {...on} />
      <input type="hidden" name="seen" value={seen} />
      <SubmitButton variant="destructive" className="self-start">
        {t("deleteConfirm")}
      </SubmitButton>
    </ActionForm>
  );
}

export function ImportBudgetForm({ hidden, ...on }: On & { hidden: boolean }) {
  const t = useTranslations("finance.budgets.import");
  return (
    <ActionForm action={importBudget}>
      <Hidden {...on} />
      <p className="max-w-3xl">
        {t("body")} {hidden ? t("hidden") : null}
      </p>
      <div className="max-w-xl">
        <Field id="budget-file" label={t("file")} hint={t("fileHint")}>
          <Input
            type="file"
            name="file"
            required
            accept=".xlsx,.csv,.txt,.tsv"
            className="h-auto py-2 file:mr-3"
          />
        </Field>
      </div>
      <SubmitButton variant="secondary" className="self-start">
        {t("button")}
      </SubmitButton>
    </ActionForm>
  );
}

export function ToRotaForm({ replaceable, ...on }: On & { replaceable: boolean }) {
  const t = useTranslations("finance.budgets.rota");
  return (
    <ActionForm action={budgetToRota}>
      <Hidden {...on} />
      {replaceable ? (
        <CheckboxTile name="replace" value="1" label={t("replace")} className="self-start" />
      ) : null}
      <Alert tone="warning" live={false} className="max-w-3xl">
        {t("warning")}
      </Alert>
      <SubmitButton className="self-start">{t("accept")}</SubmitButton>
    </ActionForm>
  );
}
