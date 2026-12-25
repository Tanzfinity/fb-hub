"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { ActionResult } from "@/core/action-result";
import type { Answer } from "../constants";
import { AnswerCard } from "./ask-panel";

/**
 * Today's operational briefing from the AI Core: prepared on request (it reads several
 * records, so it is not run on every page view), shown with the same answer card.
 */
export function BriefingPanel({
  orgSlug,
  brief,
}: {
  orgSlug: string;
  brief: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
}) {
  const t = useTranslations("aiCore");
  const { state, formAction: action, formRef } = useKeptForm(brief, {} as ActionResult);
  const answer = state.status === "success" ? (state.data as Answer | undefined) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <TintBox
        heading="h2"
        tone="cream"
        title={t("briefingHeading")}
        description={t("briefingHint")}
      >
        <BoxBody>
          <form ref={formRef} action={action}>
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <BriefingButton label={t("briefingButton")} />
          </form>
          {state.status === "error" ? (
            <Alert tone="danger" key={state.at}>
              {state.message || t("briefingFailed")}
            </Alert>
          ) : null}
        </BoxBody>
      </TintBox>
      {answer ? (
        <div aria-live="polite">
          <AnswerCard
            asked={{ question: t("briefingHeading"), answer, at: state.at ?? 0 }}
            orgSlug={orgSlug}
          />
        </div>
      ) : null}
    </div>
  );
}

function BriefingButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="secondary"
      disabled={pending}
      aria-busy={pending}
      className="w-full sm:w-auto"
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {label}
    </Button>
  );
}
