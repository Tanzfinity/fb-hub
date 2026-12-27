"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { closeDay, handInDay, reopenClosedDay, sendBackDay } from "../day-actions";

export type DayAt = { orgSlug: string; location: string; day: string; version: number };

/** The property, the day and the version that the page shows: every form of a day sends them. */
export function DayFields({ orgSlug, location, day, version }: DayAt) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="version" value={version} />
    </>
  );
}

export function HandInButton(at: DayAt) {
  const t = useTranslations("finance.close.day.act");
  return (
    <ActionForm action={handInDay}>
      <DayFields {...at} />
      <SubmitButton size="lg">{t("hand_in")}</SubmitButton>
    </ActionForm>
  );
}

/** Asks for the reason in place: sending a day back, or opening a closed one. */
function WithReason({
  at,
  action,
  open,
  why,
  hint,
  send,
  children,
}: {
  at: DayAt;
  action: typeof sendBackDay;
  open: string;
  why: string;
  hint: string;
  send: string;
  children?: React.ReactNode;
}) {
  const t = useTranslations("finance.close.day.act");
  const [asking, setAsking] = useState(false);
  // After Cancel the keyboard is back where it was.
  const [asked, setAsked] = useState(false);
  const cancel = () => {
    setAsking(false);
    setAsked(true);
  };
  if (!asking)
    return (
      <div className="flex flex-wrap items-start gap-2">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          autoFocus={asked}
          onClick={() => setAsking(true)}
        >
          {open}
        </Button>
        {children}
      </div>
    );
  return (
    <ActionForm action={action} className="w-full sm:w-96" onSuccess={() => setAsking(false)}>
      <DayFields {...at} />
      <Field id="day-why" label={why} hint={hint}>
        <Input name="reason" required maxLength={300} autoComplete="off" autoFocus />
      </Field>
      <div className="flex flex-wrap gap-2">
        <SubmitButton>{send}</SubmitButton>
        <Button type="button" variant="secondary" onClick={cancel}>
          {t("cancel")}
        </Button>
      </div>
    </ActionForm>
  );
}

/** Signing, with sending back beside it once the day was handed in. */
export function SignButtons({
  seen,
  mayReturn,
  ...at
}: DayAt & { seen: string; mayReturn: boolean }) {
  const t = useTranslations("finance.close.day.act");
  const sign = (
    <ActionForm action={closeDay}>
      <DayFields {...at} />
      <input type="hidden" name="seen" value={seen} />
      <SubmitButton size="lg">{t("sign")}</SubmitButton>
    </ActionForm>
  );
  if (!mayReturn) return sign;
  return (
    <WithReason
      at={at}
      action={sendBackDay}
      open={t("back")}
      why={t("backWhy")}
      hint={t("backHint")}
      send={t("backSend")}
    >
      {sign}
    </WithReason>
  );
}

export function ReopenButton(at: DayAt) {
  const t = useTranslations("finance.close.day.act");
  return (
    <WithReason
      at={at}
      action={reopenClosedDay}
      open={t("reopen")}
      why={t("reopenWhy")}
      hint={t("reopenHint")}
      send={t("reopen")}
    />
  );
}
