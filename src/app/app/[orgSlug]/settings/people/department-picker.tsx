"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field, Select } from "@/components/ui/form-controls";

export type PickerDepartment = { id: string; name: string; archived: boolean };

/**
 * Departments someone works in: tick one, two or more; with two or more, choose the main
 * one. Field names come from the caller, so the same picker serves the person page (one per
 * property, with "whole property") and the invite form.
 */
export function DepartmentPicker({
  idPrefix,
  deptName,
  primaryName,
  wholeName,
  departments,
  initialDepartments = [],
  initialPrimary = null,
  initialWhole = false,
  disabled = false,
}: {
  idPrefix: string;
  deptName: string;
  primaryName: string;
  /** When set, offers "the whole property" (every department), which clears the ticks. */
  wholeName?: string;
  departments: PickerDepartment[];
  initialDepartments?: string[];
  initialPrimary?: string | null;
  initialWhole?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("settings.people");
  const [whole, setWhole] = useState(initialWhole);
  const [chosen, setChosen] = useState<string[]>(initialDepartments);
  const [primary, setPrimary] = useState<string>(initialPrimary ?? initialDepartments[0] ?? "");
  const ticked = whole ? [] : departments.filter((d) => chosen.includes(d.id));
  const main = ticked.some((d) => d.id === primary) ? primary : (ticked[0]?.id ?? "");

  return (
    <div className="flex flex-col gap-2">
      {wholeName ? (
        <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
          <input
            data-controlled={whole}
            type="checkbox"
            name={wholeName}
            value="1"
            checked={whole}
            disabled={disabled}
            onChange={(e) => setWhole(e.currentTarget.checked)}
            className="size-4"
          />
          {t("wholePropertyAll")}
        </label>
      ) : null}
      {departments.length > 0 ? (
        <fieldset className="flex flex-col" disabled={disabled || whole}>
          <legend className="text-muted-foreground mb-1 text-sm">{t("departmentsLegend")}</legend>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {departments.map((d) => (
              <label key={d.id} className="inline-flex min-h-11 items-center gap-2 text-sm">
                <input
                  data-controlled={!whole && chosen.includes(d.id)}
                  type="checkbox"
                  name={deptName}
                  value={d.id}
                  checked={!whole && chosen.includes(d.id)}
                  onChange={(e) => {
                    const on = e.currentTarget.checked;
                    setChosen((c) => (on ? [...c, d.id] : c.filter((x) => x !== d.id)));
                  }}
                  className="size-4"
                />
                {d.archived ? t("departmentArchived", { name: d.name }) : d.name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {ticked.length > 1 ? (
        <Field id={`${idPrefix}-primary`} label={t("mainDepartment")}>
          <Select
            name={primaryName}
            value={main}
            disabled={disabled}
            onChange={(e) => setPrimary(e.currentTarget.value)}
          >
            {ticked.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
    </div>
  );
}
