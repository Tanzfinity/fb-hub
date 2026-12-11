import { getTranslations } from "next-intl/server";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { NATIONS } from "@/core/nations";
import { DOC_TYPES, REG_AREAS, REG_CATEGORIES } from "@/modules/regulatory/categories";

export type FactValues = {
  docType: string | null;
  effectiveFrom: string | null;
  jurisdictions: string[];
  categories: string[];
  areas: string[];
};

/** The confirmed facts about an item. Titles and official text are never edited here. */
export async function FactsFields({ idPrefix, values }: { idPrefix: string; values: FactValues }) {
  const t = await getTranslations("platformAdmin.regulatory.facts");
  const r = await getTranslations("regulatory");
  const group = (
    name: "jurisdictions" | "categories" | "areas",
    keys: readonly string[],
    label: (k: string) => string,
  ) => (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t(name)}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {keys.map((k) => (
          <CheckboxTile
            key={k}
            name={name}
            value={k}
            label={label(k)}
            defaultChecked={values[name].includes(k)}
          />
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-doc-type`}>{t("docType")}</Label>
          <Select
            id={`${idPrefix}-doc-type`}
            name="docType"
            required
            defaultValue={values.docType ?? "guidance"}
          >
            {DOC_TYPES.map((d) => (
              <option key={d} value={d}>
                {r(`docTypes.${d}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-effective`}>{t("effectiveFrom")}</Label>
          <Input
            id={`${idPrefix}-effective`}
            name="effectiveFrom"
            type="date"
            defaultValue={values.effectiveFrom ?? ""}
          />
        </div>
      </div>
      {group("jurisdictions", NATIONS, (k) => r(`nations.${k}`))}
      {group("categories", REG_CATEGORIES, (k) => r(`categories.${k}`))}
      {group("areas", REG_AREAS, (k) => r(`areas.${k}`))}
    </div>
  );
}
