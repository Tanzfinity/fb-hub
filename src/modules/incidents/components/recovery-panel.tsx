import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { formatDate } from "@/core/time";
import { saveGuestRecovery } from "@/modules/incidents/actions";
import { GUEST_AREAS, GUEST_CAUSES, GUEST_OUTCOMES, GUEST_RECOVERIES } from "../constants";

export type RecoveryRow = {
  area: string;
  cause: string;
  recovery: string[];
  cost_pence: number;
  outcome: string;
  handled_by: string | null;
  updated_at: string;
};

/** "Putting it right": managers record what a guest was given (no guest contact details). */
export async function RecoveryPanel({
  orgSlug,
  issueId,
  saved,
  handledByName,
}: {
  orgSlug: string;
  issueId: string;
  saved: RecoveryRow | null;
  handledByName: string;
}) {
  const t = await getTranslations("incidents.guest");
  const cost = saved && saved.cost_pence > 0 ? (saved.cost_pence / 100).toFixed(2) : "";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("panelTitle")}</CardTitle>
        <p className="text-muted-foreground text-sm">{t("panelHint")}</p>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground mb-4 text-sm">
          {saved
            ? t("handledBy", { name: handledByName, date: formatDate(saved.updated_at) })
            : t("notSaved")}
        </p>
        <ActionForm action={saveGuestRecovery}>
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="issueId" value={issueId} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="recovery-area" label={t("area")}>
              <Select name="area" required defaultValue={saved?.area ?? ""}>
                <option value="" disabled>
                  —
                </option>
                {GUEST_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {t(`areas.${a}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="recovery-cause" label={t("cause")}>
              <Select name="cause" required defaultValue={saved?.cause ?? ""}>
                <option value="" disabled>
                  —
                </option>
                {GUEST_CAUSES.map((c) => (
                  <option key={c} value={c}>
                    {t(`causes.${c}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t("recovery")}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {GUEST_RECOVERIES.map((r) => (
                <label key={r} className="inline-flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="recovery"
                    value={r}
                    defaultChecked={saved?.recovery.includes(r) ?? false}
                    className="accent-primary size-4"
                  />
                  {t(`recoveries.${r}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="recovery-cost" label={t("cost")} hint={t("costHint")}>
              <Input name="cost" inputMode="decimal" maxLength={10} defaultValue={cost} />
            </Field>
            <Field id="recovery-outcome" label={t("outcome")}>
              <Select name="outcome" required defaultValue={saved?.outcome ?? "unknown"}>
                {GUEST_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {t(`outcomes.${o}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <SubmitButton className="self-start">{t("save")}</SubmitButton>
        </ActionForm>
      </CardContent>
    </Card>
  );
}
