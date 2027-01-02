// Money recorded by hand against one invoice (events.invoices). Nothing is paid here.
import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { displayName } from "@/core/people";
import { formatDate } from "@/core/time";
import { Tick } from "@/core/visitor/tick";
import { recordPayment, reversePayment } from "../actions";
import type { Payment } from "../data";
import { PAYMENT_METHODS } from "../types";

export async function PaymentsBox({
  orgSlug,
  invoiceId,
  payments,
  balance,
  paid,
  people,
  today,
}: {
  orgSlug: string;
  invoiceId: string;
  payments: Payment[];
  balance: number;
  paid: number;
  people: { userId: string; name: string }[];
  today: string;
}) {
  const t = await getTranslations("events.invoices.payments");
  const form = (refund: boolean) => {
    const id = refund ? "inv-refund" : "inv-pay";
    const suggested = refund ? -balance : balance;
    return (
      <ActionForm action={recordPayment}>
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <input type="hidden" name="invoiceId" value={invoiceId} />
        <input type="hidden" name="seen" value={balance} />
        {refund ? <input type="hidden" name="refund" value="1" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${id}-amount`} label={t("amount")}>
            <Input
              name="amount"
              inputMode="decimal"
              required
              maxLength={20}
              defaultValue={suggested > 0 ? (suggested / 100).toFixed(2) : ""}
            />
          </Field>
          <Field id={`${id}-on`} label={t(refund ? "refundedOn" : "paidOn")}>
            <Input name="paidOn" type="date" required max={today} defaultValue={today} />
          </Field>
          <Field id={`${id}-method`} label={t("method")}>
            <Select name="method" defaultValue="bank">
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`methods.${m}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-ref`} label={t("reference")} hint={t("referenceHint")}>
            <Input name="reference" maxLength={100} autoComplete="off" />
          </Field>
        </div>
        {refund ? null : <Tick id={id} name="over" checked={false} label={t("over")} />}
        <SubmitButton size="sm" className="self-start">
          {t(refund ? "saveRefund" : "save")}
        </SubmitButton>
      </ActionForm>
    );
  };
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("title")}
      count={payments.length || undefined}
      description={t("description")}
    >
      <OpenRows>
        {payments.length ? null : <p className="text-muted-foreground px-5 py-4">{t("none")}</p>}
        {payments.map((p) => {
          const title = t(p.refund ? "refundRow" : "row", {
            amount: formatPence(p.amount_pence),
            method: t(`methods.${p.method}`),
          });
          const meta = [
            formatDate(p.paid_on),
            p.reference,
            p.reversed_at
              ? t("reversedMeta", {
                  date: formatDate(p.reversed_at),
                  name: displayName(people, p.reversed_by),
                  reason: p.reversed_reason ?? "",
                })
              : t("by", { name: displayName(people, p.recorded_by) }),
          ]
            .filter(Boolean)
            .join(" · ");
          return p.reversed_at ? (
            <div key={p.id} className="flex items-start justify-between gap-4 px-5 py-2.5">
              <div className="min-w-0">
                <p className="line-through">{title}</p>
                <p className="text-muted-foreground text-sm">{meta}</p>
              </div>
              <p className="text-muted-foreground shrink-0">{t("reversedWord")}</p>
            </div>
          ) : (
            <OpenRow key={p.id} title={title} meta={meta} word={t("reverse")}>
              <ActionForm action={reversePayment}>
                <input type="hidden" name="orgSlug" value={orgSlug} />
                <input type="hidden" name="paymentId" value={p.id} />
                <p className="text-muted-foreground text-sm">{t("reverseMeta")}</p>
                <Field id={`inv-rev-${p.id}`} label={t("reverseReason")}>
                  <Input name="reason" required maxLength={300} />
                </Field>
                <SubmitButton size="sm" variant="destructive" className="self-start">
                  {t("reverseButton")}
                </SubmitButton>
              </ActionForm>
            </OpenRow>
          );
        })}
        <OpenRow title={t("record")} open={balance > 0 && !payments.length}>
          {form(false)}
        </OpenRow>
        {paid > 0 ? (
          <OpenRow title={t("recordRefund")} meta={t("refundMeta")} open={balance < 0}>
            {form(true)}
          </OpenRow>
        ) : null}
      </OpenRows>
    </TintBox>
  );
}
