import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { formatDate } from "@/core/time";
import { purgeFoodSafetyRecords, setFoodSafetyRetention } from "../actions";
import { RETENTION_CHOICES } from "../constants";

export type RetentionPreview = {
  cutoff: string;
  temperatures: number;
  deliveries: number;
  signoffs: number;
};

/**
 * Owners choose how long temperature, delivery and cleaning records are kept,
 * see how many are older than that, and delete them. Nothing is deleted
 * automatically.
 */
export async function RetentionCard({
  orgSlug,
  months,
  preview,
}: {
  orgSlug: string;
  months: number | null;
  preview: RetentionPreview | null;
}) {
  const t = await getTranslations("foodSafety.retention");
  const total = preview ? preview.temperatures + preview.deliveries + preview.signoffs : 0;

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* Keyed on the saved value so the select shows it after the form resets. */}
        <ActionForm
          key={months ?? "all"}
          action={setFoodSafetyRetention}
          className="gap-3 sm:flex-row sm:items-end"
        >
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <div className="flex flex-col sm:min-w-64">
            <Field id="fs-retention" label={t("label")} hint={t("hint")}>
              <Select name="months" defaultValue={months ? String(months) : ""}>
                <option value="">{t("keepAll")}</option>
                {RETENTION_CHOICES.map((m) => (
                  <option key={m} value={m}>
                    {t("months", { months: m })}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <SubmitButton size="md" variant="secondary" className="self-start sm:self-end">
            {t("save")}
          </SubmitButton>
        </ActionForm>

        {months && preview ? (
          total > 0 ? (
            <ActionForm action={purgeFoodSafetyRecords} className="gap-3">
              <input type="hidden" name="orgSlug" value={orgSlug} />
              <Alert tone="warning" title={t("olderTitle", { date: formatDate(preview.cutoff) })}>
                {t("olderCounts", {
                  temperatures: preview.temperatures,
                  deliveries: preview.deliveries,
                  signoffs: preview.signoffs,
                })}
              </Alert>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="confirm"
                  value="yes"
                  required
                  className="accent-primary mt-0.5 size-4"
                />
                {t("confirm", { count: total })}
              </label>
              <SubmitButton size="md" variant="destructive" className="self-start">
                {t("delete")}
              </SubmitButton>
            </ActionForm>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t("nothingOlder", { date: formatDate(preview.cutoff) })}
            </p>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}
