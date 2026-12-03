"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Textarea } from "@/components/ui/form-controls";
import { logTemperature } from "../actions";
import { isInRange, parseTemperature } from "../format";

/**
 * Quick reading for one piece of equipment. When the number is outside the
 * limits the form asks what was done; the database opens a corrective action.
 */
export function TemperatureForm({
  orgSlug,
  equipment,
}: {
  orgSlug: string;
  equipment: { id: string; name: string; min_c: number | null; max_c: number | null };
}) {
  const t = useTranslations("foodSafety.temperatures");
  const [value, setValue] = useState("");
  const reading = parseTemperature(value);
  const outside = reading !== null && !isInRange(reading, equipment.min_c, equipment.max_c);
  const id = `reading-${equipment.id}`;

  return (
    <ActionForm action={logTemperature} className="gap-3" onSuccess={() => setValue("")}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="equipmentId" value={equipment.id} />
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={id}>{t("readingFor", { name: equipment.name })}</Label>
          <Input
            id={id}
            name="reading"
            inputMode="decimal"
            autoComplete="off"
            required
            placeholder="°C"
            className="tabular-nums"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={outside || undefined}
          />
        </div>
        <SubmitButton size="md">{t("log")}</SubmitButton>
      </div>
      {outside ? (
        <>
          <Alert tone="warning">{t("outsideWarning")}</Alert>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-action`}>{t("actionTaken")}</Label>
            <Textarea
              id={`${id}-action`}
              name="actionTaken"
              rows={2}
              maxLength={500}
              required
              placeholder={t("actionPlaceholder")}
            />
          </div>
        </>
      ) : null}
    </ActionForm>
  );
}
