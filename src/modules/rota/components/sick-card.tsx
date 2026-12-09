import { useTranslations } from "next-intl";
import { Thermometer } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/form-controls";
import { addDays, formatDate } from "@/core/time";
import { reportSick, setSickReturn } from "../absence-actions";

/**
 * "I'm off sick today" for the person's phone. No reason and no free text are collected;
 * once reported, the person can add the day they expect to be back.
 */
export function SickCard({
  orgSlug,
  today,
  open,
}: {
  orgSlug: string;
  today: string;
  open: { id: string; startsOn: string; endsOn: string; status: string } | null;
}) {
  const t = useTranslations("absence.sick");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Thermometer className="size-5" aria-hidden />
          {open ? t("reportedTitle") : t("title")}
        </CardTitle>
        <CardDescription>
          {open
            ? t(open.status === "approved" ? "confirmed" : "waiting", {
                from: formatDate(open.startsOn),
                to: formatDate(open.endsOn),
              })
            : t("hint")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {open ? (
          <ActionForm
            action={setSickReturn}
            className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
          >
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="requestId" value={open.id} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="sick-back">{t("backOn")}</Label>
              <Input
                id="sick-back"
                name="backOn"
                type="date"
                required
                min={addDays(open.startsOn, 1)}
                defaultValue={addDays(open.endsOn, 1)}
                aria-describedby="sick-back-hint"
              />
              <p id="sick-back-hint" className="text-muted-foreground text-xs">
                {t("backOnHint")}
              </p>
            </div>
            <SubmitButton size="md" variant="secondary">
              {t("saveReturn")}
            </SubmitButton>
          </ActionForm>
        ) : (
          <ActionForm action={reportSick} className="flex flex-col gap-2">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <SubmitButton size="lg" variant="secondary" className="w-full sm:w-auto">
              {t("report", { date: formatDate(today) })}
            </SubmitButton>
            <p className="text-muted-foreground text-xs">{t("privacy")}</p>
          </ActionForm>
        )}
      </CardContent>
    </Card>
  );
}
