"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { correctAccident, saveDecision } from "../actions";
import { DAYS_OFF, REPORTED_HOW, REPORT_CHOICES, type Accident } from "../shared";
import { AccidentFields } from "./accident-fields";

type Props = { orgSlug: string; record: Accident; today: string };

function Ids({ orgSlug, record }: Omit<Props, "today">) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="accidentId" value={record.id} />
      <input type="hidden" name="version" value={record.version} />
    </>
  );
}

/** Days off, and what somebody decided. The app sends nothing to HSE and decides nothing. */
export function DecisionForm({ orgSlug, record, today }: Props) {
  const t = useTranslations("hr.accidents");
  const [choice, setChoice] = useState(record.report_choice);
  const [back, setBack] = useState(record.back_on ?? "");
  return (
    <ActionForm action={saveDecision}>
      <Ids orgSlug={orgSlug} record={record} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="acc-back" label={t("decide.back")} hint={t("decide.backHint")}>
          <Input
            type="date"
            name="back_on"
            min={record.happened_on}
            value={back}
            onChange={(e) => setBack(e.target.value)}
          />
        </Field>
        {back ? (
          <input type="hidden" name="days_off" value={record.days_off} />
        ) : (
          <Field id="acc-days" label={t("decide.days")}>
            <Select name="days_off" defaultValue={record.days_off}>
              {DAYS_OFF.map((d) => (
                <option key={d} value={d}>
                  {t(`days.${d}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field id="acc-choice" label={t("decide.choice")}>
          <Select
            name="report_choice"
            value={choice}
            onChange={(e) => setChoice(e.target.value as typeof choice)}
          >
            {REPORT_CHOICES.map((c) => (
              <option key={c} value={c}>
                {t(`choices.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        {choice === "reported" ? (
          <>
            <Field id="acc-reported" label={t("decide.on")}>
              <Input
                type="date"
                name="reported_on"
                required
                min={record.happened_on}
                max={today}
                defaultValue={record.reported_on ?? ""}
              />
            </Field>
            <Field id="acc-how" label={t("decide.how")}>
              <Select name="reported_how" defaultValue={record.reported_how ?? "online"}>
                {REPORTED_HOW.map((h) => (
                  <option key={h} value={h}>
                    {t(`how.${h}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="acc-ref" label={t("decide.reference")} optionalLabel={t("fields.optional")}>
              <Input name="reference" maxLength={60} defaultValue={record.reference ?? ""} />
            </Field>
          </>
        ) : null}
      </div>
      {choice === "not_reportable" ? (
        <Field id="acc-reason" label={t("decide.reason")}>
          <Textarea
            name="choice_reason"
            rows={2}
            required
            minLength={3}
            maxLength={1000}
            defaultValue={record.choice_reason ?? ""}
          />
        </Field>
      ) : null}
      <SubmitButton className="self-start">{t("decide.save")}</SubmitButton>
    </ActionForm>
  );
}

export function CorrectForm({
  colleagues,
  ...props
}: Props & { colleagues: { userId: string; name: string; role: string }[] }) {
  const t = useTranslations("hr.accidents");
  return (
    <ActionForm action={correctAccident}>
      <Ids {...props} />
      <AccidentFields colleagues={colleagues} record={props.record} today={props.today} />
      <p className="text-muted-foreground text-sm">{t("correct.hint")}</p>
      <SubmitButton className="self-start">{t("correct.save")}</SubmitButton>
    </ActionForm>
  );
}
