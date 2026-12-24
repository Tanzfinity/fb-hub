"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input, Label } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { EventField } from "../fields";
import { useMounted } from "../use-mounted";

/**
 * Answers to the organisation's extra booking fields. The original answers travel in a hidden
 * field so the server saves only what changed. The answers are sent from React state, so the
 * section needs JavaScript: it stays disabled (and is not sent) until the page has loaded,
 * which means nothing typed early can be silently lost.
 */
export function ExtraDetails({
  fields,
  initial,
  onChange,
  boxed = false,
}: {
  fields: (EventField & { retired: boolean })[];
  initial: Record<string, string>;
  /** Called when the person edits an answer (lets a parent track unsaved changes). */
  onChange?: () => void;
  /** In a tinted box of its own (the function sheet editor), named by the strip. */
  boxed?: boolean;
}) {
  const t = useTranslations("events.form");
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.id, initial[f.id] ?? ""])),
  );
  const ready = useMounted();
  const body = (
    <fieldset
      className="flex flex-col gap-4"
      disabled={!ready}
      aria-busy={!ready}
      aria-label={boxed ? t("extraDetails") : undefined}
    >
      {boxed ? null : <legend className="mb-1 text-[17px] font-bold">{t("extraDetails")}</legend>}
      <p className="text-muted-foreground text-sm">{t("extraDetailsHint")}</p>
      {ready ? null : (
        <p className="text-muted-foreground text-sm" role="status">
          {t("extraDetailsLoading")}
        </p>
      )}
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
              <p id={`ev-field-${f.id}-hint`} className="text-muted-foreground text-sm">
                {t("retiredField")}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </fieldset>
  );
  if (!boxed) return body;
  return (
    <TintBox heading="h2" tone="cream" title={t("extraDetails")}>
      <BoxBody>{body}</BoxBody>
    </TintBox>
  );
}
