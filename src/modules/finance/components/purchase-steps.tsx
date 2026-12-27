"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { penceToInput } from "../money";
import {
  askMore,
  decideMore,
  endOrder,
  linkBill,
  movePurchase,
  saveOrder,
  saveReview,
  saveStillNeeded,
} from "../purchase-actions";
import type { LinkableBill } from "../purchase-load";
import type { MOVES } from "../purchase-schemas";
import { PoundsInput } from "./cost-fields";

/** The purchase, and the revision that the person was shown: an old page can't act on a newer one. */
type At = { orgSlug: string; id: string; seen: number };

function Which({ orgSlug, id, seen }: At) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen} />
    </>
  );
}

function Why({ id, label, required }: { id: string; label: string; required?: boolean }) {
  return (
    <Field id={id} label={label}>
      <Textarea name="reason" rows={2} required={required} minLength={2} maxLength={500} />
    </Field>
  );
}

/** Approves. Somebody who asked for it and is the only one who can approve is asked first. */
function Approve({
  action,
  button,
  children,
}: {
  action: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  button: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("finance.capex.act");
  const [alone, setAlone] = useState(false);
  return (
    <ActionForm
      action={async (state, fd) => {
        const result = await action(state, fd);
        setAlone(!!(result.data as { alone?: boolean } | undefined)?.alone);
        return result;
      }}
    >
      {children}
      {alone ? (
        <>
          <Alert tone="warning">{t("alone")}</Alert>
          <input type="hidden" name="confirm" value="1" />
          <div className="flex flex-wrap gap-3">
            <Button type="button" size="lg" onClick={() => setAlone(false)}>
              {t("aloneNo")}
            </Button>
            <SubmitButton variant="secondary">{t("aloneYes")}</SubmitButton>
          </div>
        </>
      ) : (
        <SubmitButton className="self-start">{button}</SubmitButton>
      )}
    </ActionForm>
  );
}

export function ApproveForm({ amount, ...at }: At & { amount: number }) {
  const t = useTranslations("finance.capex.act");
  return (
    <Approve action={movePurchase} button={t("approve", { amount: formatPence(amount) })}>
      <Which {...at} />
      <input type="hidden" name="to" value="approved" />
    </Approve>
  );
}

/** One step, with why where a reason is needed, or the day it was put to use. */
export function MoveForm({
  to,
  button,
  why,
  on,
  quiet = false,
  ...at
}: At & {
  to: (typeof MOVES)[number];
  button: string;
  why?: string;
  /** Today: asks for the day it was put to use. */
  on?: string;
  quiet?: boolean;
}) {
  const t = useTranslations("finance.capex.act");
  return (
    <ActionForm action={movePurchase}>
      <Which {...at} />
      <input type="hidden" name="to" value={to} />
      {why ? <Why id={`why-${to}`} label={why} required /> : null}
      {on ? (
        <div className="max-w-xs">
          <Field id="in-use-from" label={t("inUseFrom")}>
            <Input type="date" name="on" required max={on} defaultValue={on} />
          </Field>
        </div>
      ) : null}
      <SubmitButton variant={quiet ? "secondary" : "primary"} className="self-start">
        {button}
      </SubmitButton>
    </ActionForm>
  );
}

export function AskMoreForm(at: At) {
  const t = useTranslations("finance.capex.more");
  return (
    <ActionForm action={askMore}>
      <Which {...at} />
      <div className="max-w-xs">
        <Field id="more-amount" label={t("amount")}>
          <PoundsInput name="amount" required />
        </Field>
      </div>
      <Why id="more-why" label={t("why")} required />
      <SubmitButton className="self-start">{t("send")}</SubmitButton>
    </ActionForm>
  );
}

export function DecideMoreForm({ amount, ...at }: At & { amount: number }) {
  const t = useTranslations("finance.capex");
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Approve action={decideMore} button={t("more.yes", { amount: formatPence(amount) })}>
        <Which {...at} />
        <input type="hidden" name="yes" value="yes" />
      </Approve>
      <ActionForm action={decideMore}>
        <Which {...at} />
        <input type="hidden" name="yes" value="no" />
        <Why id="more-refused" label={t("act.refuseWhy")} required />
        <SubmitButton variant="secondary" className="self-start">
          {t("more.no")}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}

export function OrderForm({
  supplier,
  amount,
  today,
  ...at
}: At & { supplier: string; amount: number | null; today: string }) {
  const t = useTranslations("finance.capex.order");
  return (
    <ActionForm action={saveOrder}>
      <Which {...at} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="order-supplier" label={t("supplier")}>
          <Input name="supplier" required minLength={2} maxLength={120} defaultValue={supplier} />
        </Field>
        <Field id="order-net" label={t("net")}>
          <PoundsInput name="net" required defaultValue={penceToInput(amount)} />
        </Field>
        <Field id="order-vat" label={t("vat")}>
          <PoundsInput name="vat" />
        </Field>
        <Field id="order-day" label={t("orderedOn")}>
          <Input type="date" name="orderedOn" required defaultValue={today} />
        </Field>
        <Field id="order-pay" label={t("payOn")}>
          <Input type="date" name="payOn" />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}

export function EndOrderForm({
  orgSlug,
  order,
  supplier,
  billed,
}: {
  orgSlug: string;
  order: string;
  supplier: string;
  billed: boolean;
}) {
  const t = useTranslations("finance.capex.order");
  return (
    <ActionForm action={endOrder} className="flex-row flex-wrap">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="order" value={order} />
      {(billed ? (["finished", "cancelled"] as const) : (["cancelled"] as const)).map((how) => (
        <SubmitButton key={how} name="how" value={how} variant="secondary">
          <span>
            {t(how)}
            <span className="sr-only">, {supplier}</span>
          </span>
        </SubmitButton>
      ))}
    </ActionForm>
  );
}

export function StillNeededForm({ amount, ...at }: At & { amount: number | null }) {
  const t = useTranslations("finance.capex.cost");
  return (
    <ActionForm action={saveStillNeeded}>
      <Which {...at} />
      <div className="max-w-md">
        <Field id="still-needed" label={t("stillLabel")} hint={t("stillHint")}>
          <PoundsInput name="amount" defaultValue={penceToInput(amount)} />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("change")}</SubmitButton>
    </ActionForm>
  );
}

export function LinkBillForm({
  orgSlug,
  id,
  bills,
  orders,
}: {
  orgSlug: string;
  id: string;
  bills: LinkableBill[];
  orders: { id: string; supplier_name: string; net_pence: number }[];
}) {
  const t = useTranslations("finance.capex.bill");
  const name = (b: LinkableBill) => {
    const option = t("option", {
      supplier: b.supplier_name,
      amount: formatPence(b.is_credit ? -b.net_pence : b.net_pence),
      date: formatDate(b.bill_date),
    });
    return b.is_capital ? option : t("notCapital", { option });
  };
  return (
    <ActionForm action={linkBill}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="purchase" value={id} />
      <Field id="link-bill" label={t("pick")} hint={t("hint")}>
        <Select name="bill" required defaultValue="">
          <option value="" />
          {bills.map((b) => (
            <option key={b.id} value={b.id}>
              {name(b)}
            </option>
          ))}
        </Select>
      </Field>
      {orders.length ? (
        <div className="max-w-md">
          <Field id="link-order" label={t("order")}>
            <Select name="order" defaultValue={orders.length === 1 ? orders[0].id : ""}>
              <option value="">{t("noOrder")}</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.supplier_name}, {formatPence(o.net_pence)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}
      <SubmitButton className="self-start">{t("link")}</SubmitButton>
    </ActionForm>
  );
}

export function UnlinkBillForm({
  orgSlug,
  bill,
  supplier,
}: {
  orgSlug: string;
  bill: string;
  supplier: string;
}) {
  const t = useTranslations("finance.capex.bill");
  return (
    <ActionForm action={linkBill}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="bill" value={bill} />
      <SubmitButton variant="secondary">
        <span>
          {t("unlink")}
          <span className="sr-only">, {supplier}</span>
        </span>
      </SubmitButton>
    </ActionForm>
  );
}

export function ReviewForm({ months, ...at }: At & { months: (6 | 12)[] }) {
  const t = useTranslations("finance.capex.review");
  return (
    <ActionForm action={saveReview}>
      <Which {...at} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="review-months" label={t("when")}>
          <Select name="months" required defaultValue={months[0]}>
            {months.map((n) => (
              <option key={n} value={n}>
                {t("months", { months: n })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="review-benefit" label={t("benefit")}>
          <PoundsInput name="benefit" required />
        </Field>
      </div>
      <Field id="review-note" label={t("note")}>
        <Textarea name="note" rows={2} maxLength={500} />
      </Field>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
