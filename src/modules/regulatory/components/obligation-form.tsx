import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { NATIONS } from "../jurisdiction";
import { saveObligation } from "../actions";
import { OBLIGATION_STATUSES, REVIEW_FREQUENCIES } from "../schemas";

export type ObligationValues = {
  id: string;
  requirement: string;
  jurisdictions: string[];
  responsible_role: string | null;
  effective_from: string | null;
  evidence_expected: string | null;
  review_frequency: string;
  status: string;
  review_due: string | null;
};

/** Adds an obligation under a verified item, or changes one (`values`). */
export async function ObligationForm({
  orgSlug,
  itemId,
  values,
}: {
  orgSlug: string;
  itemId: string;
  values?: ObligationValues;
}) {
  const t = await getTranslations("regulatory");
  const p = values ? `reg-ob-${values.id}` : "reg-ob-new";
  return (
    <ActionForm action={saveObligation} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="itemId" value={itemId} />
      {values ? <input type="hidden" name="id" value={values.id} /> : null}
      <Field id={`${p}-req`} label={t("obligation.requirement")}>
        <Textarea
          name="requirement"
          required
          minLength={3}
          maxLength={2000}
          rows={3}
          defaultValue={values?.requirement ?? ""}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${p}-role`} label={t("obligation.responsible")} optionalLabel={t("optional")}>
          <Input
            name="responsibleRole"
            maxLength={120}
            defaultValue={values?.responsible_role ?? ""}
          />
        </Field>
        <Field id={`${p}-freq`} label={t("obligation.reviewFrequency")}>
          <Select name="reviewFrequency" defaultValue={values?.review_frequency ?? "annual"}>
            {REVIEW_FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {t(`obligation.frequencies.${f}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-from`} label={t("obligation.effectiveFrom")} optionalLabel={t("optional")}>
          <Input name="effectiveFrom" type="date" defaultValue={values?.effective_from ?? ""} />
        </Field>
        <Field id={`${p}-due`} label={t("obligation.reviewDue")} optionalLabel={t("optional")}>
          <Input name="reviewDue" type="date" defaultValue={values?.review_due ?? ""} />
        </Field>
        {values ? (
          <Field id={`${p}-status`} label={t("obligation.status")}>
            <Select name="status" defaultValue={values.status}>
              {OBLIGATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`workspace.obligationStatus.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
      <Field id={`${p}-evidence`} label={t("obligation.evidence")} optionalLabel={t("optional")}>
        <Textarea
          name="evidenceExpected"
          maxLength={1000}
          rows={2}
          defaultValue={values?.evidence_expected ?? ""}
        />
      </Field>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-semibold">{t("obligation.nations")}</legend>
        <div className="flex flex-wrap gap-x-4">
          {NATIONS.map((n) => (
            <label key={n} className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="jurisdictions"
                value={n}
                defaultChecked={values?.jurisdictions.includes(n) ?? false}
                className="size-4"
              />
              {t(`nations.${n}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <SubmitButton className="self-start">
        {values ? t("obligation.save") : t("obligation.add")}
      </SubmitButton>
    </ActionForm>
  );
}
