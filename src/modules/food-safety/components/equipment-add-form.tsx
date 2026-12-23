"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { addEquipment } from "../actions";
import { EQUIPMENT_KINDS, SUGGESTED_LIMITS, type EquipmentKind } from "../constants";

const asText = (n: number | null) => (n === null ? "" : String(n));

/** Add equipment. Choosing a type fills in suggested limits, which can be changed. */
export function EquipmentAddForm({
  orgSlug,
  locationId,
  departments,
}: {
  orgSlug: string;
  locationId: string;
  /** Null when they could not be read: the field is then left out. */
  departments: { id: string; name: string }[] | null;
}) {
  const t = useTranslations("foodSafety");
  const [kind, setKind] = useState<EquipmentKind>("fridge");
  const [min, setMin] = useState(asText(SUGGESTED_LIMITS.fridge.min));
  const [max, setMax] = useState(asText(SUGGESTED_LIMITS.fridge.max));

  function choose(next: EquipmentKind) {
    setKind(next);
    setMin(asText(SUGGESTED_LIMITS[next].min));
    setMax(asText(SUGGESTED_LIMITS[next].max));
  }

  return (
    <ActionForm action={addEquipment} onSuccess={() => choose(kind)}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="equipment-name" label={t("equipment.fields.name")}>
          <Input
            name="name"
            required
            minLength={2}
            maxLength={80}
            placeholder={t("equipment.fields.namePlaceholder")}
          />
        </Field>
        <Field id="equipment-kind" label={t("equipment.fields.kind")}>
          <Select
            name="kind"
            value={kind}
            onChange={(e) => choose(e.target.value as EquipmentKind)}
          >
            {EQUIPMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        {departments ? (
          <div className="sm:col-span-2">
            <Field
              id="equipment-department"
              label={t("equipment.fields.department")}
              optionalLabel={t("optional")}
              hint={t("equipment.departmentHint")}
            >
              <Select name="departmentId" defaultValue="">
                <option value="">{t("equipment.noDepartment")}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}
        <Field id="equipment-min" label={t("equipment.fields.min")} optionalLabel={t("optional")}>
          <Input
            name="minC"
            inputMode="decimal"
            className="tabular-nums"
            value={min}
            onChange={(e) => setMin(e.target.value)}
          />
        </Field>
        <Field id="equipment-max" label={t("equipment.fields.max")} optionalLabel={t("optional")}>
          <Input
            name="maxC"
            inputMode="decimal"
            className="tabular-nums"
            value={max}
            onChange={(e) => setMax(e.target.value)}
          />
        </Field>
      </div>
      <p className="text-muted-foreground text-sm">{t(`equipment.suggestions.${kind}`)}</p>
      <SubmitButton className="self-start">{t("equipment.add")}</SubmitButton>
    </ActionForm>
  );
}
