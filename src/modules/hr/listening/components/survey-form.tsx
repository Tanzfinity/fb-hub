"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKeep } from "@/components/forms/use-keep";
import { Alert } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDate } from "@/core/time";
import { answerSurvey } from "../actions";
import { CHOICES, type Survey } from "../shared";

const CHOICE =
  "border-input has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 min-w-0 cursor-pointer items-center justify-center rounded-sm border-[1.5px] px-1 py-1 text-center text-[15px] font-semibold has-focus-visible:outline-2";

/** The questions of a survey (drawing 5). Nothing typed is kept on the phone or put in the address. */
export function SurveyForm({ orgSlug, survey }: { orgSlug: string; survey: Survey }) {
  const t = useTranslations("hr.listening.survey");
  const keep = useKeep();
  const [answers, setAnswers] = useState<(number | string | null)[]>(() =>
    survey.questions.map(() => null),
  );
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const put = (i: number, v: number | string | null) =>
    setAnswers((all) => all.map((a, j) => (j === i ? v : a)));

  if (sent)
    return (
      <TintBox heading="h2" tone="peach" title={t("thankYou")}>
        <BoxBody role="status">{t("thankYouHint", { least: survey.least })}</BoxBody>
      </TintBox>
    );

  return (
    <form
      autoComplete="off"
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const result = await keep(() => answerSurvey(orgSlug, survey.id, answers));
          if (result.status !== "success") return setError(result.message ?? "");
          setAnswers(survey.questions.map(() => null));
          setSent(true);
        });
      }}
    >
      <TintBox
        heading="h2"
        tone="peach"
        title={t("questions", { n: survey.questions.length })}
        count={t("until", { date: formatDate(survey.ends_on) })}
      >
        {survey.questions.map((q, i) => (
          <BoxBody key={i}>
            {q.kind === "choice" ? (
              <fieldset className="flex flex-col gap-2.5">
                <legend className="mb-2.5 font-semibold break-words">{q.text}</legend>
                <div className="grid grid-cols-4 gap-2">
                  {CHOICES.map((c, n) => (
                    <label key={c} className={CHOICE}>
                      <input
                        type="radio"
                        name={`q${i}`}
                        data-controlled={answers[i] === n + 1}
                        checked={answers[i] === n + 1}
                        onChange={() => put(i, n + 1)}
                        className="sr-only"
                      />
                      {t(`choices.${c}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : (
              <Field id={`survey-${i}`} label={q.text} hint={t("wordsHint")}>
                <Textarea
                  rows={3}
                  maxLength={1000}
                  value={String(answers[i] ?? "")}
                  onChange={(e) => put(i, e.target.value || null)}
                />
              </Field>
            )}
          </BoxBody>
        ))}
        <BoxBody className="text-muted-foreground text-sm">
          {t("promise", { least: survey.least })}
        </BoxBody>
      </TintBox>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t("send")}
      </Button>
    </form>
  );
}
