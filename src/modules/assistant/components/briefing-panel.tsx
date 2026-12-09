"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";
import { ClipboardList, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { SectionHeading } from "@/components/ui/section-heading";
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
  const [state, action] = useActionState(brief, {} as ActionResult);
  const answer = state.status === "success" ? (state.data as Answer | undefined) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <SectionHeading
            title={t("briefingHeading")}
            description={t("briefingHint")}
            icon={ClipboardList}
          />
          <form action={action}>
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <BriefingButton label={t("briefingButton")} />
          </form>
          {state.status === "error" ? (
            <Alert tone="danger" key={state.at}>
              {state.message || t("briefingFailed")}
            </Alert>
          ) : null}
        </CardContent>
      </Card>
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
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <ClipboardList aria-hidden />}
      {label}
    </Button>
  );
}
