"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { saveKeepingTimes } from "../actions";
import {
  deletesTonight,
  keepChoices,
  keepsItsTime,
  keepWords,
  type KeepKind,
  type KeepRule,
} from "../keep";

/** Months for each kind of record. A shorter time deletes older records, so it has to be confirmed. */
export function KeepForm({
  orgSlug,
  version,
  rules,
  canEdit,
}: {
  orgSlug: string;
  version: number;
  rules: (KeepRule & { kind: KeepKind })[];
  canEdit: boolean;
}) {
  const t = useTranslations("hr.setup");
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const words = (m: number) => {
    const { unit, n } = keepWords(m);
    return t(`time.${unit}`, { n });
  };
  const shorter = rules.some((r) => deletesTonight(r.kind, r.months, chosen[r.kind] ?? r.months));
  const shorterClosed = rules.filter(
    (r) => keepsItsTime(r.kind) && (chosen[r.kind] ?? r.months) < r.months,
  );
  return (
    <ActionForm action={saveKeepingTimes} onSuccess={() => setChosen({})}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="seen" value={version} />
      <div className="grid gap-4 md:max-w-3xl md:grid-cols-2">
        {rules.map((r) => (
          <div key={r.kind}>
            <input type="hidden" name={`now_${r.kind}`} value={r.months} />
            <Field
              id={`keep-${r.kind}`}
              label={t(`kinds.${r.kind}`)}
              hint={
                r.by_law && r.kind !== "contracts"
                  ? t(`law.${r.kind}`, { time: words(r.least) })
                  : t("least", { time: words(r.least) })
              }
            >
              <Select
                name={`months_${r.kind}`}
                disabled={!canEdit}
                value={chosen[r.kind] ?? r.months}
                onChange={(e) => setChosen({ ...chosen, [r.kind]: Number(e.target.value) })}
              >
                {keepChoices(r).map((m) => (
                  <option key={m} value={m}>
                    {words(m)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ))}
      </div>
      {shorterClosed.map((r) => (
        <Alert key={r.kind} tone="info">
          {t(r.kind === "cases" ? "shorterCases" : "shorterChanges")}
        </Alert>
      ))}
      {shorter ? (
        <>
          <Alert tone="warning">{t("shorter")}</Alert>
          <CheckboxTile name="understood" value="on" label={t("understood")} />
        </>
      ) : null}
      {canEdit ? (
        <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
      ) : null}
    </ActionForm>
  );
}
