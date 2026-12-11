import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { REG_AREAS } from "../categories";
import type { Property } from "@/core/properties";
import { assessItem } from "../actions";
import { BUSINESS_DECISIONS } from "../schemas";

/** The business's decision on a verified item, for the whole business or one property. */
export async function AssessForm({
  orgSlug,
  itemId,
  properties,
  defaultAreas,
}: {
  orgSlug: string;
  itemId: string;
  properties: Property[];
  defaultAreas: readonly string[];
}) {
  const t = await getTranslations("regulatory");
  return (
    <ActionForm action={assessItem} className="gap-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="itemId" value={itemId} />
      <Field id="reg-assess-location" label={t("assess.property")}>
        <Select name="locationId" defaultValue="">
          <option value="">{t("item.allProperties")}</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="reg-assess-status" label={t("assess.decision")}>
        <Select name="status" defaultValue="action_required">
          {BUSINESS_DECISIONS.map((s) => (
            <option key={s} value={s}>
              {t(`item.businessStatuses.${s}`)}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">{t("assess.areas")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {REG_AREAS.map((a) => (
            <label key={a} className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="areas"
                value={a}
                defaultChecked={defaultAreas.includes(a)}
                className="size-4"
              />
              {t(`areas.${a}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="reg-assess-notes" label={t("assess.notes")} optionalLabel={t("optional")}>
        <Textarea name="notes" maxLength={4000} rows={3} />
      </Field>
      <SubmitButton className="self-start">{t("assess.save")}</SubmitButton>
    </ActionForm>
  );
}
