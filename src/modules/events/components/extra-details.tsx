"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input, Label } from "@/components/ui/form-controls";
import type { EventField } from "../fields";

/**
 * Answers to the organisation's extra booking fields. The original answers travel in a hidden
 * field so the server saves only what changed.
 */
export function ExtraDetails({
  fields,
  initial,
  onChange,
}: {
  fields: (EventField & { retired: boolean })[];
  initial: Record<string, string>;
  /** Called when the person edits an answer (lets a parent track unsaved changes). */
  onChange?: () => void;
}) {
  const t = useTranslations("events.form");
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.id, initial[f.id] ?? ""])),
  );
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-1 font-semibold">{t("extraDetails")}</legend>
      <p className="text-muted-foreground text-sm">{t("extraDetailsHint")}</p>
      <input type="hidden" name="answers" value={JSON.stringify(answers)} />
      <input type="hidden" name="answersInitial" value={JSON.stringify(initial)} />
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.id} className="flex flex-col gap-2">
            <Label htmlFor={`ev-field-${f.id}`}>{f.name}</Label>
            <Input
              id={`ev-field-${f.id}`}
              maxLength={500}
              value={answers[f.id] ?? ""}
              aria-describedby={f.retired ? `ev-field-${f.id}-hint` : undefined}
              onChange={(e) => {
                setAnswers((a) => ({ ...a, [f.id]: e.target.value }));
                onChange?.();
              }}
            />
            {f.retired ? (
              <p id={`ev-field-${f.id}-hint`} className="text-muted-foreground text-xs">
                {t("retiredField")}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
