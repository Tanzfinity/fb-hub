import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { DRILL_MONTHS } from "../martyns-law";
import { SIA_REASONS } from "../martyns-law-schemas";
import { createMlawPack, recordSiaNotice, saveMlawSite } from "../martyns-law-actions";

/** Expected capacity and drill interval for one site. */
export async function MlawSiteForm({
  orgSlug,
  locationId,
  capacity,
  note,
  drillMonths,
}: {
  orgSlug: string;
  locationId: string;
  capacity: number | null;
  note: string | null;
  drillMonths: number;
}) {
  const t = await getTranslations("regulatory.martynsLaw");
  const tr = await getTranslations("regulatory");
  return (
    <ActionForm action={saveMlawSite} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="mlaw-capacity" label={t("site.capacity")} hint={t("site.capacityHint")}>
          <Input
            name="capacity"
            type="number"
            inputMode="numeric"
            min={1}
            max={100000}
            required
            defaultValue={capacity ?? ""}
          />
        </Field>
        <Field id="mlaw-months" label={t("site.drillEvery")}>
          <Select name="drillMonths" defaultValue={String(drillMonths)}>
            {DRILL_MONTHS.map((m) => (
              <option key={m} value={m}>
                {t("site.months", { count: m })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id="mlaw-note" label={t("site.note")} optionalLabel={tr("optional")}>
        <Input name="note" maxLength={200} defaultValue={note ?? ""} />
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("site.save")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Makes the four draft procedures and drill checklists for a site. */
export async function MlawPackForm({
  orgSlug,
  locationId,
}: {
  orgSlug: string;
  locationId: string;
}) {
  const t = await getTranslations("regulatory.martynsLaw");
  return (
    <ActionForm action={createMlawPack} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <SubmitButton className="self-start">{t("pack.create")}</SubmitButton>
    </ActionForm>
  );
}

/** Adds an entry to the business's own log of SIA notifications. */
export async function MlawNoticeForm({
  orgSlug,
  locationId,
  today,
}: {
  orgSlug: string;
  locationId: string;
  today: string;
}) {
  const t = await getTranslations("regulatory.martynsLaw");
  const tr = await getTranslations("regulatory");
  return (
    <ActionForm action={recordSiaNotice} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="mlaw-sia-date" label={t("sia.date")}>
          <Input
            name="notifiedOn"
            type="date"
            min="2025-04-03"
            max={today}
            required
            defaultValue={today}
          />
        </Field>
        <Field id="mlaw-sia-reason" label={t("sia.reason")}>
          <Select name="reason" defaultValue="became_responsible">
            {SIA_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`sia.reasons.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field id="mlaw-sia-note" label={t("sia.note")} optionalLabel={tr("optional")}>
        <Input name="note" maxLength={300} />
      </Field>
      <SubmitButton variant="secondary" className="self-start">
        {t("sia.save")}
      </SubmitButton>
    </ActionForm>
  );
}
