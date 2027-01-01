"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { useNotice } from "@/components/forms/notices";
import { FormError } from "@/components/forms/form-error";
import { useKeptForm } from "@/components/forms/use-kept-form";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatDate } from "@/core/time";
import { saveLine, saveSetupStep, saveSource } from "../actions";
import { bpToInput, penceToInput } from "../money";
import { formatMonth, monthOf, periodWords } from "../months";
import {
  ACCOUNTS_IN,
  DATA_IN,
  FROM_THE_BEGINNING,
  lineStates,
  type Figure,
  type FinanceSetup,
  type LineState,
  type Owner,
  type Step,
  type Stops,
} from "../setup";
import { MonthSelect, PoundsInput } from "./cost-fields";

/** Choices as rows to tap, with an optional quiet line. */
export function Choices({
  name,
  legend,
  value,
  options,
  className = "sm:grid-cols-2",
}: {
  name: string;
  legend: string;
  value?: string | null;
  options: { value: string; label: string; hint?: string }[];
  className?: string;
}) {
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className={`grid gap-3 ${className}`}>
        {options.map((o) => (
          <label
            key={o.value}
            className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-3 py-2 has-focus-visible:outline-2"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              required
              defaultChecked={o.value === value}
              className="accent-primary size-5 shrink-0"
            />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{o.label}</span>
              {o.hint ? <span className="text-muted-foreground text-sm">{o.hint}</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** One question. `done` moves on without a field: the lists above it save on their own. */
export function StepForm({
  orgSlug,
  step,
  settings,
  seesPay,
  finished,
}: {
  orgSlug: string;
  step: Step;
  settings: FinanceSetup["settings"];
  /** Only pay access can lower the smallest group. */
  seesPay: boolean;
  /** The set-up is finished: a change is saved and stays here. */
  finished: boolean;
}) {
  const t = useTranslations("finance.setup");
  const list = step === "sources" || step === "costs";
  if (finished && (list || step === "people")) return null;
  const month = (n: number) =>
    formatMonth(`2026-${String(n).padStart(2, "0")}-01`).replace(" 2026", "");
  return (
    <ActionForm action={saveSetupStep} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="step" value={step} />
      {step === "accounts" ? (
        <Choices
          name="accountsIn"
          legend={t("ask.accounts")}
          value={settings.accounts_in}
          options={ACCOUNTS_IN.map((value) => ({ value, label: t(`accounts.${value}`) }))}
        />
      ) : null}
      {step === "figures" ? (
        <Choices
          name="dataIn"
          legend={t("ask.figures")}
          value={settings.data_in}
          options={DATA_IN.map((value) => ({
            value,
            label: t(`data.${value}`),
            hint: t(`dataHint.${value}`),
          }))}
        />
      ) : null}
      {step === "year" ? (
        <div className="max-w-sm">
          <Field id="setup-year" label={t("yearStart")}>
            <Select name="yearStart" defaultValue={settings.year_start_month}>
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {month(i + 1)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}
      {step === "day" ? (
        <div className="max-w-sm">
          <Field id="setup-day" label={t("dayEnds")}>
            <Input type="time" name="dayEnds" required defaultValue={settings.day_ends_at} />
          </Field>
        </div>
      ) : null}
      {step === "capex" ? (
        <div className="max-w-sm">
          <Field id="setup-capex" label={t("capexAmount")} hint={t("capexHint")}>
            <PoundsInput name="capex" defaultValue={penceToInput(settings.capex_min_pence)} />
          </Field>
        </div>
      ) : null}
      {step === "pay" ? (
        <div className="flex max-w-sm flex-col gap-5">
          <Field id="setup-pay" label={t("minPay")} hint={t("minPayHint")}>
            <Input
              type="number"
              name="minPay"
              required
              inputMode="numeric"
              min={seesPay ? 5 : settings.min_pay_group}
              max={1000}
              defaultValue={settings.min_pay_group}
            />
          </Field>
          {seesPay ? (
            <Field id="setup-pension" label={t("pension")} hint={t("pensionHint")}>
              <Input
                name="pension"
                required
                inputMode="decimal"
                autoComplete="off"
                maxLength={10}
                defaultValue={bpToInput(settings.pension_bp)}
              />
            </Field>
          ) : (
            <div>
              <p className="font-medium">{t("pension")}</p>
              <p>{t("pensionIs", { percent: bpToInput(settings.pension_bp) })}</p>
              <p className="text-muted-foreground text-sm">{t("pensionLocked")}</p>
            </div>
          )}
        </div>
      ) : null}
      <SubmitButton className="self-start">
        {finished
          ? t("save")
          : step === "people"
            ? t("finish")
            : t(list ? (step === "sources" ? "doneSources" : "doneCosts") : "next")}
      </SubmitButton>
    </ActionForm>
  );
}

/**
 * A form whose save may first come back with what it would undo (`data`: Stops). The list belongs to the choice
 * that was sent: after any change it is asked again, never confirmed by mistake.
 */
function useAsked(save: (state: ActionResult, fd: FormData) => Promise<ActionResult>) {
  const notice = useNotice();
  const { state, formAction, formRef, pending } = useKeptForm<ActionResult>(async (prev, fd) => {
    const result = await save(prev, fd);
    if (result.status === "success" && result.message) notice?.(result.message);
    return result;
  }, {});
  const [changedAfter, setChangedAfter] = useState<number>();
  return {
    formRef,
    formAction,
    askAgain: () => setChangedAfter(state.at),
    state,
    pending,
    stops: state.at === changedAfter ? undefined : (state.data as Stops | undefined),
  };
}

function Refused({ state }: { state: ActionResult }) {
  return state.status === "error" && !state.data ? (
    <FormError key={state.at}>{state.message}</FormError>
  ) : null;
}

/** "Change it anyway" beside the usual button while there is something to confirm. */
function SaveOrConfirm({
  stops,
  pending,
  label,
}: {
  stops?: Stops;
  pending: boolean;
  label: string;
}) {
  const t = useTranslations("finance.setup.stops");
  return (
    <div className="flex flex-wrap gap-3">
      {stops ? (
        <SubmitButton variant="destructive" name="confirm" value="1">
          {t("confirm")}
        </SubmitButton>
      ) : null}
      <SubmitButton variant="secondary" disabled={pending}>
        {label}
      </SubmitButton>
    </div>
  );
}

const midMonth = (day: string | null) => (day && !day.endsWith("-01") ? day : null);
/** The month a choice started in; empty for "from the beginning". */
const startMonth = (day: string | null) =>
  day === null || day === FROM_THE_BEGINNING ? null : monthOf(day);

/** Where one figure comes from at one property, from a month on. */
export function SourceForm({
  orgSlug,
  locationId,
  figure,
  owners,
  current,
  provider,
  since,
  providers,
  months,
}: {
  orgSlug: string;
  locationId: string;
  figure: Figure;
  owners: Owner[];
  current: Owner | null;
  provider: string | null;
  /** The day the choice that holds now started. */
  since: string | null;
  /** Tills and systems that have sent sales: value and name. */
  providers: { value: string; label: string }[];
  months: string[];
}) {
  const t = useTranslations("finance.setup");
  const tf = useTranslations("finance");
  const [owner, setOwner] = useState(current ?? "");
  // The day wins over the month, so a new month takes it away.
  const [day, setDay] = useState(midMonth(since) ?? "");
  const { formRef, formAction, askAgain, state, pending, stops } = useAsked(saveSource);
  const id = `source-${figure}`;
  const tills = owner === "takings" && providers.length > 0;
  return (
    <form ref={formRef} action={formAction} onChange={askAgain} className="flex flex-col gap-4">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="figure" value={figure} />
      <Refused state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-owner`} label={t("where")}>
          <Select
            name="owner"
            required
            value={owner}
            onChange={(e) => setOwner(e.target.value as Owner)}
          >
            {current ? null : <option value="">{tf("costs.form.choose")}</option>}
            {owners.map((o) => (
              <option key={o} value={o}>
                {tf(`owners.${o}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-from`} label={t("from")} hint={t("fromHint")}>
          <MonthSelect
            name="from"
            months={months}
            value={startMonth(since)}
            empty={t("beginning")}
            onChange={() => setDay("")}
          />
        </Field>
        {tills ? (
          <>
            <Field id={`${id}-till`} label={t("till")}>
              <Select name="provider" defaultValue={provider ?? ""}>
                <option value="">{t("anyTill")}</option>
                {providers.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${id}-day`} label={t("tillDay")} hint={t("tillDayHint")}>
              <Input type="date" name="day" value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
          </>
        ) : null}
      </div>
      {figure === "wages" && owner === "bills" ? (
        <p className="text-muted-foreground text-sm">{t("wagesNote")}</p>
      ) : null}
      {stops ? (
        <StopsList
          key={state.at}
          stops={stops}
          choice={(c) =>
            [
              tf(`owners.${c.choice as Owner}`),
              providers.find((p) => p.value === c.provider)?.label,
            ]
              .filter(Boolean)
              .join(", ")
          }
        />
      ) : null}
      <SaveOrConfirm stops={stops} pending={pending} label={t("saveSource")} />
    </form>
  );
}

/** What would no longer count or be replaced: read before "Change it anyway". */
function StopsList({
  stops,
  choice,
}: {
  stops: Stops;
  /** A replaced choice in words. */
  choice: (c: Stops["later"][number]) => string;
}) {
  const t = useTranslations("finance.setup.stops");
  const ts = useTranslations("finance.setup");
  const tf = useTranslations("finance");
  const months = (from: string, to: string | null) => {
    if (!to) return tf("months.open", { from: formatMonth(from) });
    const w = periodWords(from, to);
    return w.to ? tf("months.range", { from: w.from, to: w.to }) : w.from;
  };
  const lists = [
    ["bills", stops.bills],
    ["regular_costs", stops.regular_costs],
  ] as const;
  const { later, ...amounts } = stops;
  const counted = Object.values(amounts).some((v) => (Array.isArray(v) ? v.length : v));
  return (
    <Alert tone="warning" title={t(counted ? "title" : "laterTitle")}>
      <div className="flex flex-col gap-2">
        <p>{t(counted ? "body" : "laterBody")}</p>
        {later.length ? (
          <div>
            <p className="font-semibold">{t("later")}</p>
            <ul className="list-disc pl-5">
              {later.map((c) => (
                <li key={c.from}>
                  {t("laterRow", { from: startWords(c.from, ts), choice: choice(c) })}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {lists.map(([key, list]) =>
          list.length ? (
            <div key={key}>
              <p className="font-semibold">{t(key)}</p>
              <ul className="list-disc pl-5">
                {list.map((x, i) => (
                  <li key={i}>
                    {[x.name, x.reference, months(x.from_month, x.to_month)]
                      .filter(Boolean)
                      .join(", ")}
                  </li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
        {stops.sales_months.length ? (
          <div>
            <p className="font-semibold">{t("sales")}</p>
            <p>{stops.sales_months.map(formatMonth).join(", ")}</p>
          </div>
        ) : null}
        {stops.more ? <p>{t("more", { count: stops.more })}</p> : null}
        {stops.pay_costs ? <p>{t("pay")}</p> : null}
      </div>
    </Alert>
  );
}

/** Takes every choice for a figure back, so Finance is as it was before anyone chose. */
export function SourceHistory({
  orgSlug,
  locationId,
  figure,
  choices,
}: {
  orgSlug: string;
  locationId: string;
  figure: Figure;
  choices: { from_day: string; words: string }[];
}) {
  const t = useTranslations("finance.setup");
  if (choices.length === 0) return null;
  return (
    <div className="border-border mt-5 flex flex-col gap-3 border-t pt-4">
      <p className="font-semibold">{t("history")}</p>
      <ul className="flex flex-col gap-1">
        {choices.map((c) => (
          <li key={c.from_day}>
            {t("historyRow", { from: startWords(c.from_day, t), source: c.words })}
          </li>
        ))}
      </ul>
      <ActionForm action={saveSource}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="locationId" value={locationId} />
        <input type="hidden" name="figure" value={figure} />
        <input type="hidden" name="owner" value="" />
        <SubmitButton variant="ghost" size="sm" className="self-start">
          {t("takeBack")}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

const startWords = (day: string, t: (key: "beginning") => string) =>
  day === FROM_THE_BEGINNING
    ? t("beginning")
    : day.endsWith("-01")
      ? formatMonth(day)
      : formatDate(day);

/** Whether a cost is asked for at a property, from a month on. */
export function LineForm({
  orgSlug,
  place,
  line,
  state,
  since,
  months,
  history,
}: {
  orgSlug: string;
  /** A property, or `business` for the costs of the business itself. */
  place: string;
  line: string;
  state: LineState;
  /** The month the answer that holds now started. */
  since: string | null;
  months: string[];
  history: { from_month: string; state: LineState }[];
}) {
  const t = useTranslations("finance.setup");
  const whole = place === "business";
  const { formRef, formAction, askAgain, state: sent, pending, stops } = useAsked(saveLine);
  return (
    <form ref={formRef} action={formAction} onChange={askAgain} className="flex flex-col gap-4">
      <Refused state={sent} />
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={place} />
      <input type="hidden" name="line" value={line} />
      <Choices
        name="state"
        legend={t("stateLegend")}
        value={state}
        className="sm:grid-cols-2"
        options={lineStates(line, whole).map((value) => ({
          value,
          label: t(`states.${value}`),
          hint: whole ? undefined : t(`stateHint.${value}`),
        }))}
      />
      <div className="max-w-sm">
        <Field id={`line-${line}-from`} label={t("from")} hint={t("fromHint")}>
          <MonthSelect
            name="from"
            months={months}
            value={startMonth(since)}
            empty={t("beginning")}
          />
        </Field>
      </div>
      {history.length ? (
        <ul className="text-muted-foreground flex flex-col gap-1 text-sm">
          {history.map((h) => (
            <li key={h.from_month}>
              {t("historyState", {
                from: startWords(h.from_month, t),
                state: t(`states.${h.state}`),
              })}
            </li>
          ))}
        </ul>
      ) : null}
      {stops ? (
        <StopsList
          key={sent.at}
          stops={stops}
          choice={(c) => t(`states.${c.choice as LineState}`)}
        />
      ) : null}
      <SaveOrConfirm stops={stops} pending={pending} label={t("save")} />
    </form>
  );
}
