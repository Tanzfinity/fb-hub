"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { formatDate } from "@/core/time";
import {
  endCashPlan,
  expectInvoice,
  saveBalances,
  saveBankAccount,
  saveCashPlan,
  saveCashSettings,
  tickCash,
} from "../cash-actions";
import { PLAN_KINDS, planWay, REPEATS, type PlanKind } from "../cash-schemas";
import {
  SALES_LINES,
  USUAL_VAT_BP,
  type BankAccount,
  type CashPlan,
  type CashSettings,
} from "../cash-setup";
import { formatPence } from "@/core/money";
import { bpToInput, penceToInput } from "../money";
import { MonthSelect, PoundsInput } from "./cost-fields";
import { Choices } from "./setup-forms";

type Where = { orgSlug: string; company: string };

function Hidden({ orgSlug, company }: Where) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="company" value={company} />
    </>
  );
}

// Bank accounts -----------------------------------------------------------------------------

export function AccountForm({
  orgSlug,
  company,
  account,
  first = false,
}: Where & { account?: BankAccount; first?: boolean }) {
  const t = useTranslations("finance.cash.setup.balance");
  const id = `account-${account?.id ?? "new"}`;
  return (
    <ActionForm action={saveBankAccount} className="max-w-2xl">
      <Hidden orgSlug={orgSlug} company={company} />
      <input type="hidden" name="id" value={account?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-name`} label={t("name")} hint={account ? undefined : t("nameHint")}>
          <Input
            name="name"
            required
            minLength={2}
            maxLength={60}
            autoComplete="off"
            defaultValue={account?.name}
          />
        </Field>
        <Field id={`${id}-overdraft`} label={t("overdraft")} hint={t("overdraftHint")}>
          <PoundsInput
            name="overdraft"
            defaultValue={account?.overdraft_pence ? penceToInput(account.overdraft_pence) : ""}
          />
        </Field>
      </div>
      <SubmitButton variant={first ? "primary" : "secondary"} className="self-start">
        {account ? t("saveAccount") : t("add")}
      </SubmitButton>
    </ActionForm>
  );
}

export function CloseAccountForm({ orgSlug, company, account }: Where & { account: BankAccount }) {
  const t = useTranslations("finance.cash.setup.balance");
  return (
    <ActionForm action={saveBankAccount}>
      <Hidden orgSlug={orgSlug} company={company} />
      <input type="hidden" name="id" value={account.id} />
      <input type="hidden" name="name" value={account.name} />
      <input type="hidden" name="overdraft" value={penceToInput(account.overdraft_pence)} />
      <input type="hidden" name="closed" value="1" />
      <p>{t("closeBody")}</p>
      <SubmitButton variant="secondary" className="self-start">
        {t("close")}
      </SubmitButton>
    </ActionForm>
  );
}

/** The balances of every account on one day, because the forecast starts from their sum. */
export function BalanceForm({
  orgSlug,
  company,
  accounts,
  today,
  cancel,
}: Where & { accounts: BankAccount[]; today: string; cancel?: React.ReactNode }) {
  const t = useTranslations("finance.cash.setup.balance");
  return (
    <ActionForm action={saveBalances} className="gap-5">
      {cancel ? <input type="hidden" name="back" value="1" /> : null}
      <Hidden orgSlug={orgSlug} company={company} />
      {accounts.some((a) => a.from === "xero") ? (
        <p className="text-muted-foreground max-w-2xl text-sm">{t("xeroHint")}</p>
      ) : null}
      {accounts.map((a) =>
        a.from === "xero" ? (
          <input key={a.id} type="hidden" name={`read_${a.id}`} value="1" />
        ) : null,
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field id="balance-day" label={t("on")}>
          <Input type="date" name="day" required max={today} defaultValue={today} />
        </Field>
        {accounts.map((a) => (
          <Field
            key={a.id}
            id={`balance-${a.id}`}
            label={t("of", { name: a.name })}
            hint={
              a.pence === null || !a.on_day
                ? t("ofHint")
                : t(a.from === "xero" ? "lastXero" : "last", {
                    amount: formatPence(a.pence),
                    day: formatDate(a.on_day),
                  })
            }
          >
            {/* No number pad: an iPhone's has no minus. */}
            <Input
              name={`balance_${a.id}`}
              required={a.from !== "xero"}
              autoComplete="off"
              maxLength={20}
            />
          </Field>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-medium">{t("hasDay")}</p>
        <Choices
          name="hasDay"
          legend={t("hasDay")}
          className="max-w-2xl sm:grid-cols-2"
          options={[
            { value: "yes", label: t("hasDayYes") },
            { value: "no", label: t("hasDayNo") },
          ]}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("save")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

// The questions -------------------------------------------------------------------------------

function Part({
  orgSlug,
  company,
  part,
  children,
}: Where & { part: string; children: React.ReactNode }) {
  const t = useTranslations("finance.cash.setup");
  return (
    <ActionForm action={saveCashSettings} className="gap-5">
      <Hidden orgSlug={orgSlug} company={company} />
      <input type="hidden" name="part" value={part} />
      {children}
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function SalesFrom({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance.cash.setup");
  return (
    <Part part="sales" {...at}>
      <Choices
        name="from"
        legend={t("sales.title")}
        value={s.sales_from ?? ""}
        className="lg:grid-cols-3"
        options={[
          { value: "budget", label: t("sales.budget"), hint: t("sales.budgetHint") },
          { value: "recent", label: t("sales.recent"), hint: t("sales.recentHint") },
          { value: "", label: t("notYet") },
        ]}
      />
    </Part>
  );
}

export function PayDays({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance.cash.setup");
  const [every, setEvery] = useState<string>(s.pay_every ?? "");
  return (
    <Part part="pay" {...at}>
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field id="pay-every" label={t("pay.every")}>
          <Select name="every" value={every} onChange={(e) => setEvery(e.target.value)}>
            <option value="">{t("notYet")}</option>
            {(["month", "four_weeks", "two_weeks", "week"] as const).map((k) => (
              <option key={k} value={k}>
                {t(`pay.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        {every === "month" ? (
          <Field id="pay-day" label={t("pay.day")} hint={t("pay.dayHint")}>
            <Input
              type="number"
              name="payDay"
              inputMode="numeric"
              required
              min={1}
              max={31}
              defaultValue={s.pay_day ?? ""}
            />
          </Field>
        ) : every ? (
          <Field id="pay-start" label={t("pay.start")}>
            <Input type="date" name="payStart" required defaultValue={s.pay_start ?? ""} />
          </Field>
        ) : null}
      </div>
    </Part>
  );
}

function PaidBy({ id, value }: { id: string; value: CashSettings["vat_paid_by"] }) {
  const t = useTranslations("finance.cash.setup");
  return (
    <Field id={id} label={t("vat.paidBy")}>
      <Select name="paidBy" defaultValue={value ?? ""}>
        <option value="">{t("notYet")}</option>
        <option value="direct_debit">{t("vat.direct_debit")}</option>
        <option value="transfer">{t("vat.transfer")}</option>
      </Select>
    </Field>
  );
}

export function VatForm({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance.cash.setup");
  const [scheme, setScheme] = useState<string>(s.vat_scheme ?? "");
  const [every, setEvery] = useState(String(s.vat_every));
  const worked = scheme === "standard" || scheme === "cash";
  return (
    <Part part="vat" {...at}>
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field id="vat-scheme" label={t("vat.scheme")}>
          <Select name="scheme" value={scheme} onChange={(e) => setScheme(e.target.value)}>
            <option value="">{t("notYet")}</option>
            {(["standard", "cash", "none", "other"] as const).map((k) => (
              <option key={k} value={k}>
                {t(`vat.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        {worked ? (
          <>
            <Field id="vat-every" label={t("vat.every")}>
              <Select name="every" value={every} onChange={(e) => setEvery(e.target.value)}>
                <option value="3">{t("vat.every3")}</option>
                <option value="1">{t("vat.every1")}</option>
              </Select>
            </Field>
            {every === "3" ? (
              <Field id="vat-quarter" label={t("vat.quarter")}>
                <Select name="quarter" required defaultValue={s.vat_quarter ?? ""}>
                  <option value="">{t("notYet")}</option>
                  <option value="1">{t("vat.q1")}</option>
                  <option value="2">{t("vat.q2")}</option>
                  <option value="3">{t("vat.q3")}</option>
                </Select>
              </Field>
            ) : null}
            <PaidBy id="vat-paid-by" value={s.vat_paid_by} />
          </>
        ) : null}
      </div>
    </Part>
  );
}

export function LowestForm({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance.cash.setup.lowest");
  return (
    <Part part="lowest" {...at}>
      <div className="max-w-sm">
        <Field id="cash-lowest" label={t("label")} hint={t("hint")}>
          <PoundsInput name="lowest" defaultValue={penceToInput(s.lowest_pence)} />
        </Field>
      </div>
    </Part>
  );
}

export function DaysForm({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance.cash.setup.days");
  return (
    <Part part="days" {...at}>
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field id="cash-card" label={t("card")}>
          <Input
            type="number"
            name="card"
            inputMode="numeric"
            required
            min={0}
            max={14}
            defaultValue={s.card_days}
          />
        </Field>
        <Field id="cash-supplier" label={t("supplier")} hint={t("supplierHint")}>
          <Input
            type="number"
            name="supplier"
            inputMode="numeric"
            required
            min={0}
            max={120}
            defaultValue={s.supplier_days}
          />
        </Field>
      </div>
    </Part>
  );
}

export function HmrcForm({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance.cash.setup.hmrc");
  return (
    <Part part="hmrc" {...at}>
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field id="hmrc-share" label={t("share")} hint={t("shareHint")}>
          <Input
            name="share"
            inputMode="decimal"
            autoComplete="off"
            maxLength={7}
            defaultValue={bpToInput(s.hmrc_share_bp)}
          />
        </Field>
        <Field id="hmrc-every" label={t("every")}>
          <Select name="every" defaultValue={s.hmrc_every}>
            <option value="month">{t("month")}</option>
            <option value="quarter">{t("quarter")}</option>
          </Select>
        </Field>
        <PaidBy id="hmrc-paid-by" value={s.hmrc_paid_by} />
      </div>
    </Part>
  );
}

export function RatesForm({ settings: s, ...at }: Where & { settings: CashSettings }) {
  const t = useTranslations("finance");
  return (
    <Part part="rates" {...at}>
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SALES_LINES.map((k) => (
          <Field
            key={k}
            id={`rate-${k}`}
            label={t("cash.setup.rates.label", { name: t(`lines.${k}`) })}
          >
            <Input
              name={`rate_${k}`}
              required
              inputMode="decimal"
              autoComplete="off"
              maxLength={7}
              defaultValue={bpToInput(s.sales_vat_bp[k] ?? USUAL_VAT_BP)}
            />
          </Field>
        ))}
      </div>
    </Part>
  );
}

export function TipsForm({
  settings: s,
  today,
  ...at
}: Where & { settings: CashSettings; today: string }) {
  const t = useTranslations("finance.cash.setup.tips");
  return (
    <Part part="tips" {...at}>
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field id="tips-owed" label={t("label")} hint={t("hint")}>
          <PoundsInput name="owed" defaultValue={penceToInput(s.tips_owed_pence)} />
        </Field>
        <Field id="tips-on" label={t("on")} hint={t("onHint")}>
          <Input type="date" name="on" max={today} defaultValue={s.tips_on ?? today} />
        </Field>
      </div>
    </Part>
  );
}

// Planned payments ------------------------------------------------------------------------------

export function PlanForm({
  orgSlug,
  company,
  plan,
  kind: asked,
  today,
  months,
  cancel,
}: Where & {
  plan?: CashPlan;
  kind?: PlanKind;
  today: string;
  /** The months that a VAT return can be for, newest first. */
  months: string[];
  cancel?: React.ReactNode;
}) {
  const t = useTranslations("finance.cash.plans");
  const tf = useTranslations("finance.cash.plans.form");
  const [kind, setKind] = useState<PlanKind | "">(plan?.kind ?? asked ?? "");
  const [repeats, setRepeats] = useState<string>(
    plan?.repeats ?? (asked === "loan" ? "month" : "once"),
  );
  const vat = kind === "vat_return";
  const id = plan?.id ?? "new";
  return (
    <ActionForm action={saveCashPlan} className="gap-5">
      {cancel ? <input type="hidden" name="back" value="1" /> : null}
      <Hidden orgSlug={orgSlug} company={company} />
      <input type="hidden" name="id" value={plan?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field id={`plan-kind-${id}`} label={tf("kind")}>
          <Select
            name="kind"
            required
            value={kind}
            onChange={(e) => setKind(e.target.value as PlanKind)}
          >
            {kind ? null : <option value="">{tf("choose")}</option>}
            {PLAN_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`plan-name-${id}`} label={tf("name")} hint={tf("nameHint")}>
          <Input
            name="name"
            required
            minLength={2}
            maxLength={120}
            autoComplete="off"
            defaultValue={plan?.name}
          />
        </Field>
        {kind && planWay(kind) === null ? (
          <Field id={`plan-way-${id}`} label={tf("way")}>
            <Select
              name="way"
              required
              defaultValue={plan ? (plan.money_in ? "in" : "out") : "out"}
            >
              <option value="out">{tf("wayOut")}</option>
              <option value="in">{tf("wayIn")}</option>
            </Select>
          </Field>
        ) : null}
        <Field
          id={`plan-amount-${id}`}
          label={tf("amount")}
          hint={tf(kind === "loan" ? "loanHint" : "amountHint")}
        >
          <PoundsInput
            name="amount"
            required
            defaultValue={plan ? penceToInput(plan.amount_pence) : ""}
          />
        </Field>
        <Field id={`plan-first-${id}`} label={tf(vat || repeats === "once" ? "on" : "firstOn")}>
          <Input type="date" name="firstOn" required defaultValue={plan?.first_on ?? today} />
        </Field>
        {vat ? (
          <Field id={`plan-period-${id}`} label={tf("period")} hint={tf("periodHint")}>
            <MonthSelect
              name="vatPeriod"
              required
              months={months}
              value={plan?.vat_period}
              empty=""
            />
          </Field>
        ) : (
          <>
            <Field id={`plan-repeats-${id}`} label={tf("repeats")}>
              <Select name="repeats" value={repeats} onChange={(e) => setRepeats(e.target.value)}>
                {REPEATS.map((k) => (
                  <option key={k} value={k}>
                    {tf(k)}
                  </option>
                ))}
              </Select>
            </Field>
            {repeats === "once" ? null : (
              <Field id={`plan-last-${id}`} label={tf("lastOn")} hint={tf("lastHint")}>
                <Input type="date" name="lastOn" defaultValue={plan?.last_on ?? ""} />
              </Field>
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{tf("save")}</SubmitButton>
        {cancel}
      </div>
    </ActionForm>
  );
}

export function EndPlanForm({ id, ...at }: Where & { id: string }) {
  const t = useTranslations("finance.cash.plans");
  return (
    <ActionForm action={endCashPlan}>
      <Hidden {...at} />
      <input type="hidden" name="back" value="1" />
      <input type="hidden" name="id" value={id} />
      <p>{t("removeBody")}</p>
      <SubmitButton variant="secondary" className="self-start">
        {t("remove")}
      </SubmitButton>
    </ActionForm>
  );
}

// What was due ------------------------------------------------------------------------------------

/** Yes and No for one amount; an amount that is known to be still in the bank only asks whether it has left now. */
export function TickForm({
  orgSlug,
  company,
  itemKey,
  due,
  name,
  kept,
  comesIn,
}: Where & { itemKey: string; due: string; name: string; kept: boolean; comesIn: boolean }) {
  const t = useTranslations("finance.cash.ask");
  return (
    <ActionForm action={tickCash} className="flex-row flex-wrap items-center gap-2">
      <Hidden orgSlug={orgSlug} company={company} />
      <input type="hidden" name="key" value={itemKey} />
      <input type="hidden" name="due" value={due} />
      <SubmitButton
        size="md"
        variant="secondary"
        name="left"
        value="yes"
        aria-label={t(comesIn ? "yesIn" : "yesOf", { name })}
      >
        {t(kept ? (comesIn ? "nowIn" : "nowYes") : "yes")}
      </SubmitButton>
      {kept ? null : (
        <SubmitButton
          size="md"
          variant="secondary"
          name="left"
          value="no"
          aria-label={t(comesIn ? "noIn" : "noOf", { name })}
        >
          {t("no")}
        </SubmitButton>
      )}
    </ActionForm>
  );
}

export function ExpectForm({
  orgSlug,
  invoice,
  on,
  today,
}: {
  orgSlug: string;
  invoice: string;
  on: string | null;
  today: string;
}) {
  const t = useTranslations("finance.cash.late");
  return (
    <ActionForm action={expectInvoice} className="max-w-sm">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="invoice" value={invoice} />
      <Field id={`expect-${invoice}`} label={t("day")} hint={t("dayHint")}>
        <Input type="date" name="on" min={today} defaultValue={on ?? ""} />
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}
