import { getTranslations } from "next-intl/server";
import { CheckCircle2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { formatDateTime } from "@/core/time";
import { acknowledgeBriefing } from "../actions";

/** "I've read this" button, or when it was acknowledged. */
export async function BriefingAck({
  orgSlug,
  briefingId,
  acknowledgedAt,
  className,
}: {
  orgSlug: string;
  briefingId: string;
  acknowledgedAt: string | null;
  className?: string;
}) {
  const t = await getTranslations("briefings");
  if (acknowledgedAt) {
    return (
      <Alert tone="success" className={className}>
        {t("acknowledgedAt", { time: formatDateTime(acknowledgedAt) })}
      </Alert>
    );
  }
  return (
    <ActionForm action={acknowledgeBriefing} className={className}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="briefingId" value={briefingId} />
      <SubmitButton className="w-full sm:w-auto sm:self-start">
        <CheckCircle2 aria-hidden />
        {t("acknowledge")}
      </SubmitButton>
    </ActionForm>
  );
}
