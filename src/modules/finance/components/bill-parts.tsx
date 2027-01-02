import "server-only";
import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/feedback";
import { FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { formatPence } from "@/core/money";
import { formatDate, formatDateTime } from "@/core/time";
import type { Bill, Payment } from "../data";
import { formatMonth, periodWords } from "../months";
import { toPay, type PayState } from "../payments";
import { isTypedPay } from "../setup";
import { OwedForm, PayOneForm, UndoPaymentForm, UseCreditForm } from "./payment-forms";

type T = Awaited<ReturnType<typeof getTranslations<"finance">>>;
/** "December 2026", "from January to March 2027", "from January 2027". */
export function monthWords(t: T, from: string, to: string | null) {
  if (!to) return t("months.open", { from: periodWords(from, from).from });
  const w = periodWords(from, to);
  return w.to ? t("months.range", { from: w.from, to: w.to }) : t("months.one", { from: w.from });
}

/** A credit note takes money off, so it is shown below zero. */
export const signed = (b: Bill, pence: number) => formatPence(b.is_credit ? -pence : pence);
const statusOf = (b: Bill) =>
  b.voided_at ? "voided" : b.is_capital ? "capital" : b.is_credit ? "credit" : "counted";
const TONE = {
  counted: "success",
  credit: "neutral",
  capital: "accent",
  voided: "neutral",
} as const;
const PAY_TONE = {
  paid: "success",
  part_paid: "neutral",
  unpaid: "neutral",
  late: "danger",
  before: "neutral",
} as const satisfies Record<PayState, string>;

/** It counts and is owed, and can't be recorded as paid. */
const notApproved = (b: Bill) => b.approval === "waiting" || b.approval === "sent_back";

/** Whether it is paid says more than that it counts; without payments, only what is special about it. */
export async function BillWords({ bill: b, always = false }: { bill: Bill; always?: boolean }) {
  const t = await getTranslations("finance.costs");
  const status = statusOf(b);
  const waits = !b.voided_at && notApproved(b);
  // "To pay" says nothing beside "Not approved yet"
  const pay = waits && b.pay_state === "unpaid" ? null : (b.pay_state as PayState | null);
  return (
    <span className="inline-flex flex-wrap justify-end gap-1">
      {waits ? <Badge tone="warning">{t("notApproved")}</Badge> : null}
      {status !== "counted" || (always && !pay && !waits) ? (
        <Badge tone={TONE[status]}>{t(`status.${status}`)}</Badge>
      ) : null}
      {pay ? (
        <Badge tone={PAY_TONE[pay]}>
          {t(b.is_credit ? `creditState.${pay}` : `payState.${pay}`)}
        </Badge>
      ) : null}
    </span>
  );
}

/** What can be recorded about one bill, or one credit note. */
export async function PayParts({
  bill: b,
  credits,
  orgSlug,
  today,
  from,
  inBooks = false,
}: {
  bill: Bill;
  credits: Bill[];
  orgSlug: string;
  today: string;
  /** The month that payments started. */
  from: string;
  /** It is in the accounting software too: a payment asks whether it is there as well. */
  inBooks?: boolean;
}) {
  const t = await getTranslations("finance.costs");
  const waits = notApproved(b);
  const left = waits ? 0 : (b.left_pence ?? 0);
  const old = (b.due_date ?? b.bill_date) < from && b.paid_pence === 0;
  const before = b.pay_state === "before";
  const words = b.is_credit ? "credit" : "owed";
  const label = (o: Bill) =>
    [
      o.reference ?? formatDate(o.bill_date),
      t("owed.left", { amount: formatPence(toPay(o)) }),
    ].join(", ");
  return (
    <OpenRows className="rounded-none">
      {left > 0 ? (
        <OpenRow phoneFit title={t(b.is_credit ? "pay.titleBack" : "pay.titleOne")}>
          <PayOneForm
            key={b.seen}
            orgSlug={orgSlug}
            row={{ id: b.id, seen: b.seen, left }}
            today={today}
            back={b.is_credit}
            inBooks={inBooks}
          />
        </OpenRow>
      ) : null}
      {credits.length && !waits ? (
        <OpenRow phoneFit title={t(b.is_credit ? "credit.useHere" : "credit.useOne")}>
          <UseCreditForm
            key={b.seen}
            orgSlug={orgSlug}
            fixed={{ id: b.id, seen: b.seen, left, credit: b.is_credit }}
            others={credits.map((o) => ({
              id: o.id,
              seen: o.seen,
              left: toPay(o),
              label: label(o),
            }))}
          />
        </OpenRow>
      ) : null}
      {old ? (
        <OpenRow
          // Closes when the answer is saved: what it asks is then the opposite.
          key={b.pay_state}
          phoneFit
          title={t(`${words}.${before ? "oldTitle" : "oldOwed"}`)}
        >
          <div className="flex flex-col gap-4">
            <p>
              {t(`${words}.${before ? "oldBody" : "oldOwedBody"}`, { month: formatMonth(from) })}
            </p>
            <OwedForm orgSlug={orgSlug} id={b.id} owed={!before} credit={b.is_credit} />
          </div>
        </OpenRow>
      ) : null}
    </OpenRows>
  );
}

export async function BillDetail({
  bill: b,
  place,
  months,
  payments,
  undo,
  sent = [],
  children,
}: {
  bill: Bill;
  place: string;
  months: string;
  payments: Payment[];
  /** The business, for somebody who may undo a payment. */
  undo?: string;
  /** Who sent its photos, and when. */
  sent?: { by: string | null; at: string }[];
  children: React.ReactNode;
}) {
  const t = await getTranslations("finance");
  const f = (key: string) => t(`costs.facts.${key as "net"}`);
  return (
    <>
      <FactRows
        phoneFit
        facts={[
          !!b.voided_at && { label: f("voided"), value: b.void_reason, alert: true },
          { label: f("reference"), value: b.reference ?? t("costs.none") },
          { label: f("billDate"), value: formatDate(b.bill_date) },
          { label: f("dueDate"), value: b.due_date ? formatDate(b.due_date) : t("costs.noDue") },
          { label: f("net"), value: signed(b, b.net_pence) },
          { label: f("vat"), value: b.vat_pence ? signed(b, b.vat_pence) : t("costs.none") },
          { label: f("total"), value: signed(b, b.net_pence + b.vat_pence) },
          !!b.pay_state && {
            label: f("paid"),
            value: notApproved(b)
              ? t("costs.notApproved")
              : t(`costs.${b.is_credit ? "creditState" : "payState"}.${b.pay_state as PayState}`),
            alert: b.pay_state === "late",
          },
          !!b.paid_pence && !!b.left_pence && { label: f("left"), value: signed(b, b.left_pence) },
          { label: f("line"), value: t(`lines.${b.line as "rent"}`) },
          { label: f("area"), value: t(`areas.${b.area as "shared"}`) },
          { label: f("property"), value: place },
          isTypedPay(b.line) && { label: f("people"), value: b.people ?? t("costs.noPeople") },
          { label: f("months"), value: b.is_capital ? t("costs.status.capital") : months },
          b.one_off && { label: f("oneOff"), value: b.one_off_reason },
          !!b.note && { label: f("note"), value: b.note },
          sent.length > 0 && {
            label: t("bills.one.sent"),
            value: sent
              .map((s) => [s.by, formatDateTime(s.at)].filter(Boolean).join(", "))
              .join("; "),
          },
        ]}
      />
      {payments.length ? (
        <section aria-labelledby="payments">
          <h3 id="payments" className="border-border border-t px-5 pt-4 pb-2 font-bold">
            {t(b.is_credit ? "costs.credit.uses" : "costs.pay.list")}
          </h3>
          <OpenRows className="rounded-none">
            {payments.map((p) => (
              <OpenRow
                phoneFit
                key={p.id}
                title={`${formatDate(p.paid_on)}, ${
                  p.hidden
                    ? t(b.is_credit ? "costs.credit.onHidden" : "costs.credit.fromHidden")
                    : p.method === "credit"
                      ? t(b.is_credit ? "costs.credit.onBill" : "costs.credit.fromNote", {
                          reference: p.other_reference ?? t("costs.credit.noNumber"),
                        })
                      : t(`costs.pay.methods.${p.method as "bank"}`)
                }`}
                meta={[
                  p.reference,
                  p.recorded_by && t("costs.pay.by", { name: p.recorded_by }),
                  p.reversed_at && t("costs.undo.why", { reason: p.reversed_reason ?? "" }),
                ]
                  .filter(Boolean)
                  .join(", ")}
                word={
                  p.reversed_at ? (
                    <Badge>{t("costs.undo.done")}</Badge>
                  ) : (
                    <span className="tabular-nums">{formatPence(p.amount_pence)}</span>
                  )
                }
              >
                {undo && !p.reversed_at && !b.voided_at && !p.hidden ? (
                  <UndoPaymentForm orgSlug={undo} id={p.id} />
                ) : (
                  <p>
                    {t("costs.pay.recorded", {
                      amount: formatPence(p.amount_pence),
                      when: formatDateTime(p.recorded_at),
                    })}
                  </p>
                )}
              </OpenRow>
            ))}
          </OpenRows>
        </section>
      ) : null}
      {children}
    </>
  );
}
