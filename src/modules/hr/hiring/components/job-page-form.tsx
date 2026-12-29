"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { saveJobPage } from "../actions";
import { READY_QUESTIONS, type JobPage } from "../shared";
import { ProtectedNote } from "./vacancy-forms";

const MOST = 5;

export function JobPageForm({
  orgSlug,
  page,
  origin,
}: {
  orgSlug: string;
  page: JobPage;
  origin: string;
}) {
  const t = useTranslations("hr.hiring.page");
  const [questions, setQuestions] = useState<string[]>(page.questions ?? []);
  const ready = READY_QUESTIONS.map((k) => t(`ready.${k}`)).filter((q) => !questions.includes(q));
  return (
    <ActionForm action={saveJobPage} errorInView className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="seen" value={page.version} />
      <CheckboxTile
        name="on"
        value="on"
        label={t("on")}
        hint={t("onHint")}
        defaultChecked={page.on}
      />
      <Field id="page-text" label={t("text")} hint={t("textHint")}>
        <Textarea name="text" rows={4} maxLength={2000} defaultValue={page.text ?? ""} />
      </Field>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">{t("questions")}</legend>
        <p className="text-muted-foreground text-sm">{t("questionsHint")}</p>
        {questions.map((q, i) => (
          <div key={i} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field id={`page-question-${i}`} label={t("question", { n: i + 1 })}>
                <Input
                  name="questions"
                  maxLength={200}
                  value={q}
                  onChange={(e) =>
                    setQuestions((all) => all.map((x, n) => (n === i ? e.target.value : x)))
                  }
                />
              </Field>
            </div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setQuestions((all) => all.filter((_, n) => n !== i))}
            >
              <span>
                {t("remove")}
                <span className="sr-only">, {t("question", { n: i + 1 })}</span>
              </span>
            </Button>
          </div>
        ))}
        {questions.length < MOST ? (
          <div className="flex flex-wrap gap-2">
            {ready.map((q) => (
              <Button
                key={q}
                type="button"
                size="sm"
                variant="secondary"
                className="h-auto min-h-11 py-2 text-left whitespace-normal"
                onClick={() => setQuestions((all) => [...all, q])}
              >
                {q}
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setQuestions((all) => [...all, ""])}
            >
              {t("own")}
            </Button>
          </div>
        ) : null}
        <ProtectedNote text={questions.join("\n")} />
      </fieldset>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="page-slug" label={t("slug")} hint={t("slugHint", { origin })}>
          <Input
            name="slug"
            required
            maxLength={48}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            defaultValue={page.slug ?? ""}
          />
        </Field>
        <Field id="page-phone" label={t("phone")} hint={t("phoneHint")}>
          <Input name="phone" type="tel" required maxLength={30} defaultValue={page.phone ?? ""} />
        </Field>
        <Field id="page-privacy" label={t("privacy")} hint={t("privacyHint")}>
          <Input
            name="privacy"
            type="url"
            required
            maxLength={300}
            placeholder="https://"
            defaultValue={page.privacy_url ?? ""}
          />
        </Field>
        <Field id="page-limit" label={t("limit")} hint={t("limitHint")}>
          <Input
            name="limit"
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            required
            defaultValue={page.daily_limit}
          />
        </Field>
      </div>
      <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
