import { getTranslations } from "next-intl/server";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { SubmitButton } from "@/components/forms/submit-button";
import { formatDate } from "@/core/time";
import { GUEST_AREAS, GUEST_CAUSES, GUEST_OUTCOMES, GUEST_RECOVERIES } from "../constants";
import { recoveryKey } from "../guest/schema";

export type RecoveryRow = {
  area: string;
  cause: string;
  recovery: string[];
  cost_pence: number;
  outcome: string;
  handled_by: string | null;
  updated_at: string;
};

/**
 * "Putting it right": managers record what a guest was given (no guest contact details). Part of
 * the issue's own form (`updateIssue`), so either button saves both boxes.
 */
export async function RecoveryPanel({
  saved,
  handledByName,
}: {
  saved: RecoveryRow | null;
  handledByName: string;
}) {
  const t = await getTranslations("incidents.guest");
  const cost = saved && saved.cost_pence > 0 ? (saved.cost_pence / 100).toFixed(2) : "";

  const was = recoveryKey({
    area: saved?.area ?? "",
    cause: saved?.cause ?? "",
    recovery: saved?.recovery ?? [],
    cost,
    outcome: saved?.outcome ?? "unknown",
  });

  return (
    <TintBox heading="h2" title={t("panelTitle")} tone="cream" description={t("panelHint")}>
      <BoxBody>
        <p className="text-muted-foreground">
          {saved
            ? t("handledBy", { name: handledByName, date: formatDate(saved.updated_at) })
            : t("notSaved")}
        </p>
        <input type="hidden" name="recoveryWas" value={was} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="recovery-area" label={t("area")}>
            <Select name="area" defaultValue={saved?.area ?? ""}>
              <option value="" disabled={saved !== null}>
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
            <Select name="cause" defaultValue={saved?.cause ?? ""}>
              <option value="" disabled={saved !== null}>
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
              <label key={r} className="inline-flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  name="recovery"
                  value={r}
                  defaultChecked={saved?.recovery.includes(r) ?? false}
                  className="accent-primary size-5"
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
      </BoxBody>
    </TintBox>
  );
}
