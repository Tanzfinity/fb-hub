"use client";

import { Fragment, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { billPaidOut, saveBanking, saveDay, undoBanking } from "../day-actions";
import {
  cardDifferenceOf,
  cashDifferenceOf,
  dayTotals,
  leftOut,
  OTHER_KINDS,
  type DayRecord,
  type DaySale,
} from "../day-close";
import { differenceWords, exact } from "../day-words";
import { penceToInput } from "../money";
import type { Say } from "../pl-words";
import { areaChoices, type SetupLine } from "../setup";
import { PoundsInput } from "./cost-fields";
import { DayFields, type DayAt } from "./day-sign";

type Props = { at: DayAt; record: DayRecord };

const typed = (pence: number | null | undefined) => penceToInput(pence ?? null);

function Part({ at, what, children }: { at: DayAt; what: string; children: React.ReactNode }) {
  const t = useTranslations("finance.close.day.fill");
  return (
    <ActionForm action={saveDay} className="gap-5">
      <DayFields {...at} />
      <input type="hidden" name="what" value={what} />
      {children}
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

function SaleFields({ sale }: { sale: DaySale }) {
  const t = useTranslations("finance.close.day.fill");
  const ts = useTranslations("finance.close.day.streamNames");
  const k = sale.stream;
  const stream = ts(k);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="sr-only">{stream}</legend>
      {sale.from_system && sale.net_pence !== null ? (
        <p className="font-semibold">{t("fromTill", { stream, amount: exact(sale.net_pence) })}</p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {sale.from_system ? null : (
          // A new box when the amount changed elsewhere, so that what it showed and what it holds are the same.
          <Fragment key={sale.net_pence}>
            <input type="hidden" name={`was_${k}`} value={sale.net_pence ?? ""} />
            <Field id={`net-${k}`} label={t("net", { stream })}>
              <PoundsInput name={`net_${k}`} defaultValue={typed(sale.net_pence)} />
            </Field>
          </Fragment>
        )}
        <Field id={`vat-${k}`} label={t("vat", { stream })}>
          <PoundsInput name={`vat_${k}`} defaultValue={typed(sale.vat_pence)} />
        </Field>
        {k === "food_drink" ? (
          <>
            <Field id="food" label={t("food")} hint={t("splitHint")}>
              <PoundsInput name={`food_${k}`} defaultValue={typed(sale.food_pence)} />
            </Field>
            <Field id="drink" label={t("drink")}>
              <PoundsInput name={`drink_${k}`} defaultValue={typed(sale.drink_pence)} />
            </Field>
          </>
        ) : null}
      </div>
    </fieldset>
  );
}

export function SalesForm({ at, record }: Props) {
  const t = useTranslations("finance.close.day.fill");
  const ts = useTranslations("finance.close.day.streamNames");
  // Events and Spa send their own.
  const sales = record.figures.sales.filter((s) => s.owner === "takings" && s.status !== "monthly");
  const monthly = record.figures.sales
    .filter((s) => s.status === "monthly")
    .map((s) => (
      <p key={s.stream} className="text-muted-foreground text-sm">
        {t("monthly", { stream: ts(s.stream) })}
      </p>
    ));
  if (!sales.length) return <div className="flex flex-col gap-3">{monthly}</div>;
  return (
    <Part at={at} what="sales">
      {sales.map((s) => (
        <SaleFields key={s.stream} sale={s} />
      ))}
      {monthly}
    </Part>
  );
}

export function OtherForm({ at, record }: Props) {
  const t = useTranslations("finance.close.day.fill");
  const others = record.figures.other;
  const own = (kind: string) => others.find((o) => o.kind === kind && !o.payment_id);
  const linked = others.filter((o) => o.payment_id && !o.undone);
  const events = [
    ...linked.map((o) => ({ id: o.payment_id!, invoice: o.what ?? "", pence: o.pence, on: true })),
    ...record.offers.map((o) => ({ ...o, on: false })),
  ];
  return (
    <Part at={at} what="other">
      <div className="grid gap-4 sm:grid-cols-2">
        {OTHER_KINDS.map((kind) => (
          <Field
            key={kind}
            id={`other-${kind}`}
            label={t(kind === "other" ? "otherMoney" : kind)}
            optionalLabel={t("optional")}
          >
            <PoundsInput name={`other_${kind}`} defaultValue={typed(own(kind)?.pence)} />
          </Field>
        ))}
        <Field id="other-what" label={t("what")} optionalLabel={t("optional")}>
          <Input
            name="what_other"
            maxLength={120}
            autoComplete="off"
            defaultValue={own("other")?.what ?? ""}
          />
        </Field>
      </div>
      {events.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold">{t("events")}</legend>
          <p className="text-muted-foreground text-sm">{t("eventsHint")}</p>
          {events.map((e) => (
            <CheckboxTile
              key={`${e.id}-${e.on}`}
              name={`event_${e.id}`}
              value="on"
              defaultChecked={e.on}
              label={
                "method" in e
                  ? t("event", {
                      invoice: e.invoice,
                      amount: exact(e.pence),
                      method: t.has(`methods.${e.method}` as "methods.card")
                        ? t(`methods.${e.method}` as "methods.card")
                        : t("methods.other"),
                    })
                  : `${e.invoice}, ${exact(e.pence)}`
              }
            />
          ))}
        </fieldset>
      ) : null}
    </Part>
  );
}

export function ReportsForm({ at, record }: Props) {
  const t = useTranslations("finance.close.day.fill");
  const tp = useTranslations("finance.close.day.payNames");
  const { payments } = record.figures;
  const tills = record.figures.tills.filter((x) => !x.not_used);
  return (
    <Part at={at} what="reports">
      {tills.map((x) => (
        <fieldset key={x.id}>
          <legend className="mb-2 font-bold">{x.name}</legend>
          <div className="grid grid-cols-2 gap-4">
            <Field id={`cash-${x.id}`} label={t("cash")}>
              <PoundsInput
                name={`cash_${x.id}`}
                aria-label={`${x.name}, ${t("cash")}`}
                defaultValue={typed(x.cash_reported)}
              />
            </Field>
            <Field id={`card-${x.id}`} label={t("card")}>
              <PoundsInput
                name={`card_${x.id}`}
                aria-label={`${x.name}, ${t("card")}`}
                defaultValue={typed(x.card_reported)}
              />
            </Field>
          </div>
        </fieldset>
      ))}
      {payments.length ? (
        <fieldset>
          <legend className="mb-2 font-bold">{t("whole")}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {payments.map((p) => (
              <Field key={p.kind} id={`pay-${p.kind}`} label={tp(p.kind)}>
                <PoundsInput name={`pay_${p.kind}`} defaultValue={typed(p.pence)} />
              </Field>
            ))}
          </div>
        </fieldset>
      ) : null}
    </Part>
  );
}

export function ReasonsForm({ at, record }: Props) {
  const t = useTranslations("finance.close.day.fill");
  const td = useTranslations("finance.close.day") as unknown as Say;
  const { tills, reason } = record.figures;
  const report = dayTotals(record.figures).reportDifference;
  const asked = tills
    .map((x) => ({ x, off: [cashDifferenceOf(x), cardDifferenceOf(x)].filter((d) => d) }))
    .filter(({ x, off }) => off.length || x.reason);
  const day = Boolean(report) || reason !== null;
  if (!asked.length && !day) return <p>{t("reasonNone")}</p>;
  return (
    <Part at={at} what="reasons">
      {asked.map(({ x, off }) => (
        <Field
          key={x.id}
          id={`reason-${x.id}`}
          label={t("reasonFor", {
            till: x.name,
            difference: off.length ? off.map((d) => differenceWords(td, d)).join(", ") : "£0",
          })}
          hint={
            x.said
              ? td("tills.said", { name: x.counted_by ?? td("somebody"), reason: x.said })
              : t("reasonHint")
          }
        >
          <Input
            name={`reason_${x.id}`}
            maxLength={300}
            autoComplete="off"
            defaultValue={x.reason ?? ""}
          />
        </Field>
      ))}
      {day ? (
        <Field
          id="reason-day"
          label={t("reasonDay", { difference: differenceWords(td, report) })}
          hint={t("reasonHint")}
        >
          <Input name="reason_day" maxLength={300} autoComplete="off" defaultValue={reason ?? ""} />
        </Field>
      ) : null}
    </Part>
  );
}

/** A till that was put away was counted on this day, or somebody says why it was not used. */
export function UnusedForm({ at, record }: Props) {
  const t = useTranslations("finance.close.day.fill");
  return (
    <Part at={at} what="unused">
      {leftOut(record.figures).map((x) => (
        <Field
          key={x.id}
          id={`unused-${x.id}`}
          label={t("unusedWhy", { till: x.name })}
          hint={t("unusedHint")}
        >
          <Input
            name={`unused_${x.id}`}
            maxLength={300}
            autoComplete="off"
            defaultValue={x.not_used ?? ""}
          />
        </Field>
      ))}
    </Part>
  );
}

/** Makes a bill of what was paid out of a till: the amount is the till's, so it is not asked. */
export function PaidOutBillForm({
  orgSlug,
  id,
  pence,
  what,
  lines,
}: {
  orgSlug: string;
  id: string;
  pence: number;
  what: string;
  lines: SetupLine[];
}) {
  const t = useTranslations("finance.close.day.out");
  const tf = useTranslations("finance");
  const [line, setLine] = useState("");
  const byArea = lines.find((l) => l.key === line)?.by_area ?? false;
  return (
    <ActionForm action={billPaidOut}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="pence" value={pence} />
      <p>{t("amount", { amount: exact(pence) })}</p>
      <Field id={`out-${id}-supplier`} label={t("supplier")} hint={what}>
        <Input name="supplier" required maxLength={120} autoComplete="off" />
      </Field>
      <Field id={`out-${id}-line`} label={t("line")}>
        <Select name="line" required value={line} onChange={(e) => setLine(e.target.value)}>
          <option value="">{t("choose")}</option>
          {lines.map((l) => (
            <option key={l.key} value={l.key}>
              {tf(`lines.${l.key}` as "lines.rent")}
            </option>
          ))}
        </Select>
      </Field>
      {byArea ? (
        <Field id={`out-${id}-area`} label={t("area")}>
          <Select name="area" required defaultValue="">
            <option value="">{t("choose")}</option>
            {areaChoices(true).map((a) => (
              <option key={a} value={a}>
                {tf(`areas.${a}`)}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="area" value="shared" />
      )}
      <Field id={`out-${id}-vat`} label={t("vat")} hint={t("vatHint")}>
        <PoundsInput name="vat" />
      </Field>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

type Place = { orgSlug: string; location: string };

export function BankingForm({ today, left, ...at }: Place & { today: string; left: number }) {
  const t = useTranslations("finance.close.month.bank");
  return (
    <ActionForm action={saveBanking}>
      <input type="hidden" name="orgSlug" value={at.orgSlug} />
      <input type="hidden" name="location" value={at.location} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="bank-on" label={t("on")}>
          <Input type="date" name="on" required max={today} defaultValue={today} />
        </Field>
        <Field id="bank-amount" label={t("amount")}>
          <PoundsInput name="amount" required defaultValue={left > 0 ? penceToInput(left) : ""} />
        </Field>
      </div>
      <Field id="bank-reference" label={t("reference")} optionalLabel={t("optional")}>
        <Input name="reference" maxLength={80} autoComplete="off" />
      </Field>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function UndoBankingForm({ id, about, ...at }: Place & { id: string; about: string }) {
  const t = useTranslations("finance.close.month.bank");
  return (
    <ActionForm action={undoBanking}>
      <input type="hidden" name="orgSlug" value={at.orgSlug} />
      <input type="hidden" name="location" value={at.location} />
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="secondary">
        {t("undo")}
        <span className="sr-only">: {about}</span>
      </SubmitButton>
    </ActionForm>
  );
}
