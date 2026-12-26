import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { deleteCondition, saveCondition } from "../licence-actions";
import type { ConditionRow } from "../licence-data";
import type { ControlOption } from "../controls";
import type { ControlKind } from "../schemas";
import { ControlPicker } from "./control-picker";

/**
 * The conditions written on the licence ("From your licence"), each with the checks that show
 * it is met, or a "No check linked" gap marker.
 */
export async function ConditionList({
  orgSlug,
  licenceId,
  conditions,
  options,
  canEdit,
}: {
  orgSlug: string;
  licenceId: string;
  conditions: ConditionRow[];
  options: Record<ControlKind, ControlOption[]>;
  canEdit: boolean;
}) {
  const t = await getTranslations("regulatory");
  return (
    <>
      {conditions.length === 0 ? (
        <BoxBody>
          <p className="text-muted-foreground">{t("licences.noConditions")}</p>
        </BoxBody>
      ) : null}
      <OpenRows>
        {conditions.map((c) => (
          <OpenRow
            phoneFit
            key={c.id}
            title={
              <span className="whitespace-pre-line">
                {c.number ? `${c.number}  ` : ""}
                <span className="font-normal">{c.text}</span>
              </span>
            }
            word={c.links.length === 0 ? t("licences.gap") : undefined}
            alert
          >
            <div className="flex flex-col gap-4">
              <ControlPicker
                orgSlug={orgSlug}
                target={{ conditionId: c.id }}
                links={c.links}
                options={options}
                canEdit={canEdit}
              />
              {canEdit ? (
                <ActionForm action={deleteCondition} className="gap-0" hideSuccess>
                  <input type="hidden" name="orgSlug" value={orgSlug} />
                  <input type="hidden" name="id" value={c.id} />
                  <Button type="submit" variant="secondary" className="self-start">
                    {t("licences.deleteCondition")}
                    <span className="sr-only"> {c.number ?? c.text.slice(0, 40)}</span>
                  </Button>
                </ActionForm>
              ) : null}
            </div>
          </OpenRow>
        ))}
        {canEdit ? (
          <OpenRow title={t("licences.addCondition")}>
            <ActionForm action={saveCondition} className="gap-3">
              <input type="hidden" name="orgSlug" value={orgSlug} />
              <input type="hidden" name="licenceId" value={licenceId} />
              <Field
                id={`reg-cond-no-${licenceId}`}
                label={t("licences.conditionNumber")}
                optionalLabel={t("optional")}
              >
                <Input name="number" maxLength={40} />
              </Field>
              <Field id={`reg-cond-text-${licenceId}`} label={t("licences.conditionText")}>
                <Textarea name="text" required maxLength={4000} rows={3} />
              </Field>
              <SubmitButton className="self-start">{t("licences.saveCondition")}</SubmitButton>
            </ActionForm>
          </OpenRow>
        ) : null}
      </OpenRows>
    </>
  );
}
