import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input } from "@/components/ui/form-controls";
import { londonToday } from "@/core/time";
import { saveHiring } from "../actions";

export type HiringSettings = {
  dpia: { applicants?: { on: string } };
  parts: { applicants: boolean };
  vacancy_approval: boolean;
};

/** Hiring: its switch needs the date of the business's own DPIA. */
export function HiringForm({
  orgSlug,
  version,
  settings,
}: {
  orgSlug: string;
  version: number;
  settings: HiringSettings;
}) {
  const t = useTranslations("hr.setup.hiring");
  const ts = useTranslations("hr.setup.safe");
  return (
    <ActionForm action={saveHiring} className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="seen" value={version} />
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Field id="hiring-dpia" label={t("dpia")} hint={ts("dpiaHint")}>
          <Input
            name="dpiaApplicants"
            type="date"
            max={londonToday()}
            defaultValue={settings.dpia.applicants?.on ?? ""}
          />
        </Field>
        <CheckboxTile
          name="applicants"
          value="on"
          label={t("part")}
          hint={t("partHint")}
          defaultChecked={settings.parts.applicants}
          className="md:mt-7"
        />
      </div>
      <CheckboxTile
        name="approval"
        value="on"
        label={t("approval")}
        hint={t("approvalHint")}
        defaultChecked={settings.vacancy_approval}
      />
      <SubmitButton className="self-start max-md:w-full">{ts("save")}</SubmitButton>
    </ActionForm>
  );
}
