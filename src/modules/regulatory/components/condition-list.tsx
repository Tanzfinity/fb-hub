import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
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
    <div className="flex flex-col gap-4">
      {conditions.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("licences.noConditions")}</p>
      ) : (
        <ol className="flex flex-col gap-4">
          {conditions.map((c) => (
            <li
              key={c.id}
              className="border-border flex flex-col gap-2 border-b pb-4 last:border-0"
            >
              <div className="flex flex-wrap items-start gap-2">
                {c.number ? <span className="font-semibold">{c.number}</span> : null}
                <p className="min-w-0 flex-1 text-sm whitespace-pre-line">{c.text}</p>
                {c.links.length === 0 ? <Badge tone="warning">{t("licences.gap")}</Badge> : null}
              </div>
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
                  <Button type="submit" variant="ghost" size="sm" className="min-h-11 self-start">
                    {t("licences.deleteCondition")}
                    <span className="sr-only"> {c.number ?? c.text.slice(0, 40)}</span>
                  </Button>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {canEdit ? (
        <details className="border-border rounded-md border p-3">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">
            {t("licences.addCondition")}
          </summary>
          <ActionForm action={saveCondition} className="mt-2 gap-3">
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
        </details>
      ) : null}
    </div>
  );
}
