"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { cn } from "@/lib/utils";
import { payBills, setOwed, undoPayment, useCredit as sendCredit } from "../actions";
import { penceToInput } from "../money";
import {
  PAY_METHODS,
  payItems,
  payTotals,
  type OwedKey,
  type PayRow,
  type Ticked,
} from "../payments";
import { PoundsInput } from "./cost-fields";
import { Choices } from "./setup-forms";

type Row = PayRow & {
  title: string;
  meta: string;
  href: string;
  part: boolean;
  /** Not approved yet: it is owed, and can't be marked as paid. */
  waits: boolean;
};
export type PayGroup = { key: OwedKey; pence: number; rows: Row[] };

/** The day, how, and the reference: the same for one bill and for many. */
function PaidFields({ today, id }: { today: string; id: string }) {
  const t = useTranslations("finance.costs.pay");
  const tc = useTranslations("common");
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field id={`${id}-on`} label={t("on")}>
        <Input type="date" name="paidOn" required max={today} defaultValue={today} />
      </Field>
      <Field id={`${id}-method`} label={t("method")}>
        <Select name="method" required defaultValue="bank">
          {PAY_METHODS.map((m) => (
            <option key={m} value={m}>
              {t(`methods.${m}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${id}-reference`} label={t("reference")} optionalLabel={tc("optional")}>
        <Input name="reference" maxLength={80} autoComplete="off" />
      </Field>
    </div>
  );
}

/** While a bill is in Xero: without an answer a payment that comes from there would be a guess. */
function InBooks({ count, onSay }: { count: number; onSay: (said: boolean) => void }) {
  const t = useTranslations("finance.costs.pay.books");
  return (
    <div
      className="flex flex-col gap-2"
      onChange={(e) => {
        const box = e.target as unknown as HTMLInputElement;
        if (box.name === "inBooks") onSay(box.value === "yes");
      }}
    >
      <p className="font-semibold">{t("ask")}</p>
      <p className="text-muted-foreground text-sm">{t("hint", { count })}</p>
      <Choices
        name="inBooks"
        legend={t("ask")}
        options={[
          { value: "yes", label: t("yes"), hint: t("yesHint") },
          { value: "no", label: t("no"), hint: t("noHint") },
        ]}
      />
    </div>
  );
}

/** Every bill with something left to pay, by when it is due. Ticking some of them records one payment for each. */
export function PayBillsForm({
  orgSlug,
  groups,
  today,
  mayPay,
  inBooks = [],
}: {
  orgSlug: string;
  groups: PayGroup[];
  today: string;
  mayPay: boolean;
  /** Bills that are in the accounting software too. */
  inBooks?: string[];
}) {
  const t = useTranslations("finance.costs");
  const [ticked, setTicked] = useState<Ticked>({});
  const [said, setSaid] = useState<boolean | null>(null);
  const books = inBooks.filter((id) => ticked[id] !== undefined);
  const rows = groups.flatMap((g) => g.rows);
  const { count, pence, wrong } = payTotals(rows, ticked);
  const tick = (list: Row[], on: boolean) =>
    setTicked((was) => {
      const next = { ...was };
      for (const r of list.filter((x) => !x.waits)) {
        if (on) next[r.id] ??= penceToInput(r.left);
        else delete next[r.id];
      }
      return next;
    });
  const box = "accent-primary size-5 shrink-0";
  return (
    <ActionForm
      action={payBills}
      onSuccess={() => {
        setTicked({});
        setSaid(null);
      }}
      className="gap-5"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input
        type="hidden"
        name="items"
        value={JSON.stringify(payItems(rows, ticked, { bills: books, said }))}
      />
      {groups.map((g) => {
        const payable = g.rows.filter((r) => !r.waits);
        const all = payable.length > 0 && payable.every((r) => ticked[r.id] !== undefined);
        return (
          <TintBox
            key={g.key}
            heading="h2"
            tone={g.key === "late" ? "peach" : "cream"}
            title={t(`owed.groups.${g.key}`)}
            count={t("owed.groupCount", { count: g.rows.length, amount: formatPence(g.pence) })}
          >
            {mayPay && payable.length > 1 ? (
              <label className="border-border flex min-h-11 cursor-pointer items-center gap-3 border-t px-5 text-sm font-medium">
                <input
                  type="checkbox"
                  className={box}
                  checked={all}
                  data-controlled={all}
                  onChange={(e) => tick(g.rows, e.target.checked)}
                />
                {t("owed.all")}
              </label>
            ) : null}
            <ul className="divide-border border-border divide-y overflow-hidden rounded-b-[13px] border-t">
              {g.rows.map((r) => {
                const on = ticked[r.id] !== undefined;
                return (
                  <li key={r.id} className={on ? "bg-tint" : undefined}>
                    <div className="flex items-start gap-1 pr-5">
                      {mayPay && !r.waits ? (
                        <label className="flex size-14 shrink-0 cursor-pointer items-center justify-center">
                          <span className="sr-only">{t("owed.tick", { supplier: r.title })}</span>
                          <input
                            type="checkbox"
                            className={box}
                            checked={on}
                            data-controlled={on}
                            onChange={(e) => tick([r], e.target.checked)}
                          />
                        </label>
                      ) : (
                        <span className={cn("shrink-0", mayPay ? "w-14" : "w-4")} />
                      )}
                      <div className="min-w-0 flex-1 py-3">
                        <Link
                          href={r.href}
                          className="relative font-bold break-words before:absolute before:inset-x-0 before:-inset-y-2.5 hover:underline"
                        >
                          {r.title}
                        </Link>
                        <p className="text-muted-foreground text-sm break-words">{r.meta}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1 py-3">
                        <span className="font-bold tabular-nums">{formatPence(r.left)}</span>
                        {r.part ? <Badge tone="neutral">{t("payState.part_paid")}</Badge> : null}
                        {r.waits ? <Badge tone="warning">{t("notApproved")}</Badge> : null}
                      </div>
                    </div>
                    {on ? (
                      <div className="max-w-xs px-5 pb-4 sm:pl-15">
                        <Field
                          id={`pay-${r.id}`}
                          label={t("pay.amountFor", { supplier: r.title })}
                          error={
                            wrong.includes(r.id)
                              ? t("pay.upTo", { amount: formatPence(r.left) })
                              : undefined
                          }
                        >
                          <PoundsInput
                            value={ticked[r.id]}
                            onChange={(e) => setTicked({ ...ticked, [r.id]: e.target.value })}
                          />
                        </Field>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </TintBox>
        );
      })}
      {/* The list can be long: what is ticked, and the way to the end of it, stay in view. */}
      {count ? (
        <div className="bg-ink text-ink-foreground sticky bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-10 flex items-center justify-between gap-4 rounded-full py-1 pr-2 pl-5 shadow-lg md:bottom-4">
          <span aria-live="polite" className="font-semibold tabular-nums">
            {t("owed.groupCount", { count, amount: formatPence(pence) })}
          </span>
          <a
            href="#mark-as-paid"
            className="inline-flex min-h-11 items-center rounded-full px-4 font-semibold underline underline-offset-4"
          >
            {t("pay.title")}
          </a>
        </div>
      ) : null}
      {mayPay ? (
        <TintBox
          id="mark-as-paid"
          className="scroll-mt-24"
          heading="h2"
          tone="mauve"
          title={t("pay.title")}
          count={count ? t("owed.groupCount", { count, amount: formatPence(pence) }) : undefined}
        >
          <div className="border-border flex flex-col gap-4 border-t px-5 pt-4 pb-5">
            {count ? (
              <>
                <PaidFields today={today} id="pay-many" />
                {books.length ? <InBooks count={books.length} onSay={setSaid} /> : null}
                <p className="text-muted-foreground text-sm">{t("pay.never")}</p>
                <SubmitButton className="self-start" disabled={wrong.length > 0}>
                  {t("pay.action", { count })}
                </SubmitButton>
              </>
            ) : (
              <p>{t("pay.none")}</p>
            )}
          </div>
        </TintBox>
      ) : null}
    </ActionForm>
  );
}

/** One bill, or a credit note that the supplier paid back. */
export function PayOneForm({
  orgSlug,
  row,
  today,
  back = false,
  inBooks = false,
}: {
  orgSlug: string;
  row: PayRow;
  today: string;
  back?: boolean;
  /** The bill is in the accounting software too. */
  inBooks?: boolean;
}) {
  const t = useTranslations("finance.costs.pay");
  const [typed, setTyped] = useState(penceToInput(row.left));
  const [said, setSaid] = useState<boolean | null>(null);
  const ticked = { [row.id]: typed };
  const wrong = payTotals([row], ticked).wrong.length > 0;
  return (
    <ActionForm action={payBills}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input
        type="hidden"
        name="items"
        value={JSON.stringify(payItems([row], ticked, { bills: inBooks ? [row.id] : [], said }))}
      />
      {back ? <input type="hidden" name="back" value="on" /> : null}
      <div className="max-w-xs">
        <Field
          id="pay-amount"
          label={t("amount")}
          error={wrong ? t("upTo", { amount: formatPence(row.left) }) : undefined}
        >
          <PoundsInput required value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
      </div>
      <PaidFields today={today} id="pay-one" />
      {inBooks ? <InBooks count={1} onSay={setSaid} /> : null}
      <p className="text-muted-foreground text-sm">{t(back ? "neverBack" : "never")}</p>
      <SubmitButton className="self-start" disabled={wrong}>
        {t(back ? "actionBack" : "actionOne")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Takes a credit note off a bill of the same supplier. One of the two is the bill on the page. */
export function UseCreditForm({
  orgSlug,
  fixed,
  others,
}: {
  orgSlug: string;
  fixed: PayRow & { credit: boolean };
  others: (PayRow & { label: string })[];
}) {
  const t = useTranslations("finance.costs.credit");
  const [id, setId] = useState(others[0].id);
  const other = others.find((o) => o.id === id) ?? others[0];
  const most = Math.min(fixed.left, other.left);
  return (
    <ActionForm action={sendCredit}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name={fixed.credit ? "credit" : "bill"} value={fixed.id} />
      <input type="hidden" name={fixed.credit ? "creditSeen" : "billSeen"} value={fixed.seen} />
      <input type="hidden" name={fixed.credit ? "billSeen" : "creditSeen"} value={other.seen} />
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
        <Field id="credit-other" label={t(fixed.credit ? "bill" : "note")}>
          <Select
            name={fixed.credit ? "bill" : "credit"}
            required
            value={other.id}
            onChange={(e) => setId(e.target.value)}
          >
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="credit-amount"
          label={t("amount")}
          hint={t("most", { amount: formatPence(most) })}
        >
          <PoundsInput key={other.id} name="amount" required defaultValue={penceToInput(most)} />
        </Field>
      </div>
      <SubmitButton className="self-start">{t("action")}</SubmitButton>
    </ActionForm>
  );
}

export function UndoPaymentForm({ orgSlug, id }: { orgSlug: string; id: string }) {
  const t = useTranslations("finance.costs.undo");
  return (
    <ActionForm action={undoPayment}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <p className="text-muted-foreground">{t("hint")}</p>
      <Field id={`undo-${id}`} label={t("reason")}>
        <Input name="reason" required minLength={2} maxLength={300} />
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("action")}
      </SubmitButton>
    </ActionForm>
  );
}

/** A bill or a credit note from before payments were recorded: still to be paid or used, or settled after all. */
export function OwedForm({
  orgSlug,
  id,
  owed,
  credit,
}: {
  orgSlug: string;
  id: string;
  owed: boolean;
  credit: boolean;
}) {
  const t = useTranslations("finance.costs.owed");
  return (
    <ActionForm action={setOwed}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      {owed ? null : <input type="hidden" name="owed" value="on" />}
      <SubmitButton variant="secondary" className="self-start">
        {t(owed ? "markPaid" : credit ? "markUnused" : "markOwed")}
      </SubmitButton>
    </ActionForm>
  );
}
