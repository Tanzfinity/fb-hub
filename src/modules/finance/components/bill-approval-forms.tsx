"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { decideBill } from "../bill-approval-actions";
import { APPROVE_FORM } from "./bill-approval-form-id";

/** The bill, and the version of it that the person was shown: an old page can't approve a changed bill. */
type At = { orgSlug: string; bill: string; seen: string };
const BACK = "send-back";

function Which({ orgSlug, bill, seen, decision }: At & { decision: string }) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="bill" value={bill} />
      <input type="hidden" name="seen" value={seen} />
      <input type="hidden" name="decision" value={decision} />
    </>
  );
}

/** On a computer the button is in the head of the page. */
export function ApproveForm({ label, ...at }: At & { label: string }) {
  return (
    <ActionForm id={APPROVE_FORM} action={decideBill}>
      <Which {...at} decision="approve" />
      <SubmitButton className="w-full lg:hidden">{label}</SubmitButton>
    </ActionForm>
  );
}

/** `inHead`: on a computer the button is in the head of the page. */
export function SendBackForm({ inHead, ...at }: At & { inHead: boolean }) {
  const t = useTranslations("finance.bills.approve");
  return (
    <details id={BACK} className="group scroll-mt-24">
      <summary
        className={cn(
          buttonVariants({ variant: "secondary", size: "lg" }),
          "cursor-pointer list-none group-open:hidden max-lg:w-full [&::-webkit-details-marker]:hidden",
          inHead && "lg:hidden",
        )}
      >
        {t("sendBackLong")}
      </summary>
      <ActionForm action={decideBill}>
        <Which {...at} decision="send_back" />
        <Field id="bill-question" label={t("question")} hint={t("questionHint")}>
          <Textarea name="note" rows={3} required minLength={2} maxLength={300} />
        </Field>
        <SubmitButton variant="secondary" className="self-start max-lg:w-full">
          {t("sendBack")}
        </SubmitButton>
      </ActionForm>
    </details>
  );
}

/** Opens the question on a computer. */
export function SendBackButton() {
  const t = useTranslations("finance.bills.approve");
  return (
    <Button
      type="button"
      variant="secondary"
      className="max-lg:hidden"
      onClick={() => {
        const box = document.getElementById(BACK) as HTMLDetailsElement | null;
        if (!box) return;
        box.open = true;
        box.querySelector("textarea")?.focus();
      }}
    >
      {t("sendBack")}
    </Button>
  );
}

/** The person who typed it in answers, and it waits for approval again. */
export function AnswerForm(at: At) {
  const t = useTranslations("finance.bills.approve");
  const tc = useTranslations("common");
  return (
    <ActionForm action={decideBill}>
      <Which {...at} decision="send" />
      <Field id="bill-answer" label={t("answer")} optionalLabel={tc("optional")}>
        <Textarea name="note" rows={3} minLength={2} maxLength={300} />
      </Field>
      <SubmitButton className="self-start max-lg:w-full">{t("sendAgain")}</SubmitButton>
    </ActionForm>
  );
}
