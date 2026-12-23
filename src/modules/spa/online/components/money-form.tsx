"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { formatPence, poundsToPence } from "@/core/money";
import { moveMoneyAction } from "../payment-actions";

/** Charge a fee, or give money back: amount and reason, then one clear question before it happens. */
export function MoneyForm({
  orgSlug,
  bookingId,
  kind,
  maxPence,
  guest,
  card,
}: {
  orgSlug: string;
  bookingId: string;
  kind: "fee" | "refund";
  maxPence: number;
  guest: string;
  card: string;
}) {
  const t = useTranslations("spa.payments");
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [amount, setAmount] = useState((maxPence / 100).toFixed(2));
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<"amount" | "reason" | null>(null);
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (asking) question.current?.focus();
  }, [asking]);

  if (!open) {
    return (
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => setOpen(true)}
      >
        {t(`${kind}.open`)}
      </Button>
    );
  }
  const pence = poundsToPence(amount);
  const id = `spa-money-${kind}`;
  if (!asking) {
    return (
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const wrong =
            !pence || pence > maxPence || (kind === "fee" && pence < 30)
              ? "amount"
              : reason.trim()
                ? null
                : "reason";
          setProblem(wrong);
          if (wrong) document.getElementById(`${id}-${wrong}`)?.focus();
          else setAsking(true);
        }}
      >
        <Field
          id={`${id}-amount`}
          label={t("amount")}
          hint={t(`${kind}.most`, { price: formatPence(maxPence) })}
          error={problem === "amount" ? t("errors.amount") : undefined}
        >
          <Input
            inputMode="decimal"
            required
            maxLength={12}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field
          id={`${id}-reason`}
          label={t("reason")}
          hint={t("reasonHint")}
          error={problem === "reason" ? t("errors.reason") : undefined}
        >
          <Input
            required
            maxLength={300}
            autoComplete="off"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t("review")}</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    );
  }
  return (
    <ActionForm
      action={moveMoneyAction}
      onSuccess={() => {
        setAsking(false);
        setOpen(false);
      }}
    >
      {Object.entries({ orgSlug, bookingId, kind, amount, reason }).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <p ref={question} tabIndex={-1} className="font-semibold break-words outline-none">
        {t(`${kind}.ask`, { price: formatPence(pence ?? 0), guest, card })}
      </p>
      <p className="text-sm break-words">{t("reasonGiven", { reason: reason.trim() })}</p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="md" variant={kind === "fee" ? "destructive" : "primary"}>
          {t(`${kind}.confirm`, { price: formatPence(pence ?? 0) })}
        </SubmitButton>
        <Button type="button" variant="secondary" onClick={() => setAsking(false)}>
          {t("back")}
        </Button>
      </div>
    </ActionForm>
  );
}
