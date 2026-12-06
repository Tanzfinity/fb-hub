"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Label, Select } from "@/components/ui/form-controls";
import type { TemplateChoice } from "../data";
import { suggestedTemplateId } from "../template-choice";

/**
 * Template choice for a new booking. Follows the event type select until the person picks a
 * template by hand. Without JavaScript it is a plain select that starts on the template suggested
 * for the booking's initial type (or no template) and does not follow later type changes.
 */
export function TemplatePicker({
  choices,
  initialType,
}: {
  choices: TemplateChoice[];
  initialType: string;
}) {
  const t = useTranslations("events.form");
  const [value, setValue] = useState(() => suggestedTemplateId(choices, initialType, "", false));
  const byHand = useRef(false);

  useEffect(() => {
    const typeSelect = document.getElementById("ev-type");
    if (!typeSelect) return;
    const onChange = () =>
      setValue((current) =>
        suggestedTemplateId(
          choices,
          (typeSelect as HTMLSelectElement).value,
          current,
          byHand.current,
        ),
      );
    // The browser may restore the type select's value (back navigation, form restore) before
    // this runs: follow the value it shows now, and again when the page is shown from the cache.
    onChange();
    typeSelect.addEventListener("change", onChange);
    window.addEventListener("pageshow", onChange);
    return () => {
      typeSelect.removeEventListener("change", onChange);
      window.removeEventListener("pageshow", onChange);
    };
  }, [choices]);

  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <Label htmlFor="ev-template">{t("template")}</Label>
      <Select
        id="ev-template"
        name="templateId"
        value={value}
        aria-describedby="ev-template-hint"
        onChange={(e) => {
          byHand.current = true;
          setValue(e.target.value);
        }}
      >
        <option value="">{t("noTemplate")}</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <p id="ev-template-hint" className="text-muted-foreground text-xs">
        {t("templateHint")}
      </p>
    </div>
  );
}
