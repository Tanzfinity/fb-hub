"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { addDays, londonToday } from "@/core/time";
import { sendSurvey } from "../actions";
import { MOST_QUESTIONS, placeValue, type Place } from "../shared";

/** HR writes a survey: up to five questions, who gets it and the last day. It can't be changed after sending. */
export function SendSurveyForm({
  orgSlug,
  places,
  written,
  least,
}: {
  orgSlug: string;
  places: Place[];
  /** Written answers are on in HR set-up. */
  written: boolean;
  least: number;
}) {
  const t = useTranslations("hr.listening.surveys");
  const [rows, setRows] = useState([0]);
  const enough = places.filter((p) => p.people >= least);
  const today = londonToday();
  if (!enough.length)
    return (
      <Alert tone="info" live={false}>
        {t("tooFew", { least })}
      </Alert>
    );
  return (
    <ActionForm
      action={sendSurvey}
      className="md:max-w-3xl"
      errorInView
      onSuccess={() => setRows([(rows.at(-1) ?? 0) + 1])}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <ClientIdField />
      <Field id="survey-title" label={t("name")}>
        <Input
          name="title"
          required
          minLength={2}
          maxLength={80}
          placeholder={t("namePlaceholder")}
        />
      </Field>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="survey-place" label={t("who")} hint={t("whoHint", { least })}>
          <Select name="place" defaultValue={placeValue(enough[0])}>
            {enough.map((p) => (
              <option key={placeValue(p)} value={placeValue(p)}>
                {t("placeOption", { name: p.name ?? t("everybody"), n: p.people })}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="survey-ends" label={t("lastDay")} hint={t("lastDayHint")}>
          <Input
            name="endsOn"
            type="date"
            required
            min={addDays(today, 2)}
            max={addDays(today, 60)}
            defaultValue={addDays(today, 7)}
          />
        </Field>
      </div>
      {rows.map((key, i) => (
        <div key={key} className="grid items-start gap-3 md:grid-cols-[1fr_12rem_auto]">
          <Field id={`survey-q-${key}`} label={t("question", { n: i + 1 })}>
            <Input
              name="question"
              required
              minLength={3}
              maxLength={200}
              placeholder={i ? undefined : t("questionPlaceholder")}
            />
          </Field>
          {written ? (
            <Field id={`survey-k-${key}`} label={t("answer")}>
              <Select name="kind" defaultValue="choice">
                <option value="choice">{t("kinds.choice")}</option>
                <option value="words">{t("kinds.words")}</option>
              </Select>
            </Field>
          ) : (
            <input type="hidden" name="kind" value="choice" />
          )}
          {rows.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              className="self-start md:mt-7"
              onClick={() => setRows(rows.filter((r) => r !== key))}
            >
              <span>
                {t("remove")}
                <span className="sr-only">, {t("question", { n: i + 1 })}</span>
              </span>
            </Button>
          ) : null}
        </div>
      ))}
      {rows.length < MOST_QUESTIONS ? (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          onClick={() => setRows([...rows, Math.max(...rows) + 1])}
        >
          {t("addQuestion")}
        </Button>
      ) : null}
      <p className="text-muted-foreground text-sm">{t("sendHint")}</p>
      <SubmitButton className="self-start max-md:w-full">{t("send")}</SubmitButton>
    </ActionForm>
  );
}
