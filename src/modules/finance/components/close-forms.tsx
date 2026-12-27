"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatDate } from "@/core/time";
import { closeMonth, releaseWages, reopenDay, reopenMonth, saveClosedDays } from "../actions";
import type { AskHidden } from "../action-tools";
import { formatMonth } from "../months";

type At = { orgSlug: string; place: string; month: string };

function Hidden({ orgSlug, place, month }: At) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={place} />
      <input type="hidden" name="month" value={month} />
    </>
  );
}

/** A form that would hide wages for good asks first: the same press again does it, or the person leaves it as it is. */
function AskingForm({
  action,
  children,
  button,
  anyway,
}: {
  action: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  button: string;
  anyway: string;
}) {
  const t = useTranslations("finance.pl.close.ask");
  const [ask, setAsk] = useState<AskHidden | null>(null);
  return (
    <ActionForm
      action={async (state, fd) => {
        const result = await action(state, fd);
        setAsk((result.data as AskHidden | undefined) ?? null);
        return result;
      }}
    >
      {children}
      {ask ? (
        <>
          <Alert tone="warning">{ask.warning}</Alert>
          <input type="hidden" name="hidden" value={ask.hidden} />
          <div className="flex flex-wrap gap-3">
            <Button type="button" size="lg" onClick={() => setAsk(null)}>
              {t("stop")}
            </Button>
            <SubmitButton variant="secondary">{anyway}</SubmitButton>
          </div>
        </>
      ) : (
        <SubmitButton className="self-start">{button}</SubmitButton>
      )}
    </ActionForm>
  );
}

/** Gives out the wage totals of a month that somebody without pay access closed. */
export function ReleaseWagesForm(at: At) {
  const t = useTranslations("finance.pl.close");
  return (
    <AskingForm action={releaseWages} button={t("release")} anyway={t("ask.release")}>
      <Hidden {...at} />
      <p className="text-muted-foreground max-w-xl text-sm">{t("releaseHint")}</p>
    </AskingForm>
  );
}

export function CloseMonthForm({
  askDays,
  askOpenDays,
  wages,
  ...at
}: At & {
  askDays: boolean;
  askOpenDays: boolean;
  wages: "wagesWithPay" | "wagesWithoutPay" | "wagesEnded";
}) {
  const t = useTranslations("finance.pl.close");
  return (
    <AskingForm
      action={closeMonth}
      button={t("button", { month: formatMonth(at.month) })}
      anyway={t("ask.close")}
    >
      <Hidden {...at} />
      {askDays ? (
        <CheckboxTile
          name="confirmDays"
          value="1"
          label={t("confirmDays")}
          className="self-start"
        />
      ) : null}
      {askOpenDays ? (
        <CheckboxTile
          name="confirmOpenDays"
          value="1"
          label={t("confirmOpenDays")}
          className="self-start"
        />
      ) : null}
      <div className="max-w-xl">
        <Field
          id={`close-reason-${at.place}`}
          label={t("reason")}
          optionalLabel={t("reasonOptional")}
        >
          <Input name="reason" maxLength={300} autoComplete="off" />
        </Field>
      </div>
      <p className="text-muted-foreground max-w-xl text-sm">{t(wages)}</p>
    </AskingForm>
  );
}

/** `ends`: what is said about the wages that people with "See wage totals" read of this month, or were told are hidden. */
export function ReopenMonthForm({
  ends,
  ...at
}: At & { ends: "reopenEnds" | "reopenEndsPartly" | "reopenHidden" | null }) {
  const t = useTranslations("finance.pl.close");
  return (
    <ActionForm action={reopenMonth}>
      <Hidden {...at} />
      <div className="max-w-xl">
        <Field id={`reopen-reason-${at.place}`} label={t("reopenReason")} hint={t("reopenHint")}>
          <Input name="reason" required maxLength={300} autoComplete="off" />
        </Field>
      </div>
      {ends ? <p className="max-w-xl font-semibold">{t(ends)}</p> : null}
      <SubmitButton variant="secondary" className="self-start">
        {t("reopen", { month: formatMonth(at.month) })}
      </SubmitButton>
    </ActionForm>
  );
}

/** Marks days as closed, so that nobody asks for their takings. */
export function ClosedDaysForm({ days, ...at }: At & { days: string[] }) {
  const t = useTranslations("finance.pl.closedDays");
  return (
    <ActionForm action={saveClosedDays}>
      <Hidden {...at} />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-semibold">{t("legend")}</legend>
        <p className="text-muted-foreground text-sm">{t("add")}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {days.map((day) => (
            <CheckboxTile key={day} name={`day_${day}`} value="1" label={formatDate(day)} />
          ))}
        </div>
      </fieldset>
      <div className="max-w-xl">
        <Field id={`closed-reason-${at.place}`} label={t("reason")} hint={t("reasonHint")}>
          <Input name="reason" required maxLength={200} autoComplete="off" />
        </Field>
      </div>
      <SubmitButton variant="secondary" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Takes back a day that was marked as closed by mistake. */
export function OpenDayForm({ first, last, ...at }: At & { first: string; last: string }) {
  const t = useTranslations("finance.pl.closedDays");
  return (
    <ActionForm action={reopenDay}>
      <Hidden {...at} />
      <p className="font-semibold">{t("undoTitle")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <Field id={`open-day-${at.place}`} label={t("undoDay")}>
          <Input type="date" name="day" required min={first} max={last} />
        </Field>
        <SubmitButton variant="secondary">{t("undo")}</SubmitButton>
      </div>
    </ActionForm>
  );
}
