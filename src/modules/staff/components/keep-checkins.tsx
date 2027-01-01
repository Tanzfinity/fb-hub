"use client";

import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { setNewStarterKeepMonths } from "../new-starter-actions";

/**
 * How long check-ins are kept. A shorter time deletes older ones, so it has to be confirmed, as in HR settings. The words come from the
 * server, so that the browser doesn't get every message of the staff pages.
 */
export function KeepCheckins({
  orgSlug,
  months,
  choices,
  words,
}: {
  orgSlug: string;
  months: number;
  choices: { months: number; label: string }[];
  words: Record<"label" | "hint" | "shorter" | "understood" | "save", string>;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const chosen = picked ?? months;
  return (
    <ActionForm
      action={setNewStarterKeepMonths}
      onSuccess={() => setPicked(null)}
      className="max-w-3xl"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="now" value={months} />
      <Field id="ns-keep" label={words.label} hint={words.hint}>
        <Select name="months" value={chosen} onChange={(e) => setPicked(Number(e.target.value))}>
          {choices.map((c) => (
            <option key={c.months} value={c.months}>
              {c.label}
            </option>
          ))}
        </Select>
      </Field>
      {chosen < months ? (
        <>
          <Alert tone="warning">{words.shorter}</Alert>
          <CheckboxTile name="understood" value="on" label={words.understood} />
        </>
      ) : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        {words.save}
      </SubmitButton>
    </ActionForm>
  );
}
