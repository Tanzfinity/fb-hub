"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import type { ActionResult } from "@/core/action-result";
import { saveCourse } from "../actions";
import type { CourseInput } from "../schemas";

type Lesson = { key: string; title: string; body: string };
type Question = { key: string; prompt: string; options: string[]; correct: number };

let counter = 0;
const newKey = () => `k${Date.now()}${counter++}`;

function move<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function CourseEditor({
  orgSlug,
  courseId,
  initial,
  procedures,
  versionNote,
}: {
  orgSlug: string;
  courseId: string | null;
  initial: CourseInput;
  procedures: { id: string; title: string }[];
  versionNote?: string;
}) {
  const t = useTranslations("training.editor");
  const tc = useTranslations("training");
  const [state, action] = useActionState<ActionResult, FormData>(saveCourse, {});
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [validMonths, setValidMonths] = useState(String(initial.validMonths ?? ""));
  const [passMark, setPassMark] = useState(String(initial.passMark));
  const [linkedSopId, setLinkedSopId] = useState(initial.linkedSopId);
  const [assignOnSopPublish, setAssignOnSopPublish] = useState(initial.assignOnSopPublish);
  const [lessons, setLessons] = useState<Lesson[]>(
    (initial.lessons.length ? initial.lessons : [{ title: "", body: "" }]).map((l) => ({
      ...l,
      key: newKey(),
    })),
  );
  const [questions, setQuestions] = useState<Question[]>(
    initial.questions.map((q) => ({ ...q, key: newKey() })),
  );

  const patchLesson = (key: string, p: Partial<Lesson>) =>
    setLessons((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const patchQuestion = (key: string, p: Partial<Question>) =>
    setQuestions((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const payload = JSON.stringify({
    title,
    description,
    validMonths,
    passMark: Number(passMark) || 0,
    linkedSopId,
    assignOnSopPublish: Boolean(linkedSopId) && assignOnSopPublish,
    lessons: lessons.map(({ title, body }) => ({ title, body })),
    questions: questions.map(({ prompt, options, correct }) => ({ prompt, options, correct })),
  });

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="courseId" value={courseId ?? ""} />
      <input type="hidden" name="payload" value={payload} />
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {versionNote ? <Alert tone="info">{versionNote}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("detailsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="course-title" label={t("title")}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={160}
                placeholder={t("titlePlaceholder")}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id="course-description" label={t("description")} optionalLabel={tc("optional")}>
              <Textarea
                value={description}
                maxLength={1000}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-20"
              />
            </Field>
          </div>
          <Field id="course-pass" label={t("passMark")} hint={t("passMarkHint")}>
            <Input
              type="number"
              min={0}
              max={100}
              value={passMark}
              onChange={(e) => setPassMark(e.target.value)}
            />
          </Field>
          <Field
            id="course-valid"
            label={t("validMonths")}
            hint={t("validMonthsHint")}
            optionalLabel={tc("optional")}
          >
            <Input
              type="number"
              min={1}
              max={120}
              value={validMonths}
              onChange={(e) => setValidMonths(e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id="course-sop" label={t("linkedSop")} hint={t("linkedSopHint")}>
              <Select value={linkedSopId} onChange={(e) => setLinkedSopId(e.target.value)}>
                <option value="">{t("noSop")}</option>
                {procedures.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {linkedSopId ? (
            <Label className="flex items-center gap-3 sm:col-span-2">
              <input
                type="checkbox"
                checked={assignOnSopPublish}
                onChange={(e) => setAssignOnSopPublish(e.target.checked)}
                className="accent-primary size-5"
              />
              {t("assignOnSopPublish")}
            </Label>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("lessonsTitle")}</CardTitle>
          <CardDescription>{t("lessonsDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ol className="flex flex-col gap-3">
            {lessons.map((l, i) => (
              <li key={l.key} className="border-border bg-background rounded-md border p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-sm font-semibold">
                    {t("lessonNumber", { number: i + 1 })}
                  </span>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={i === 0}
                      onClick={() => setLessons((x) => move(x, i, -1))}
                      aria-label={t("moveUp")}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={i === lessons.length - 1}
                      onClick={() => setLessons((x) => move(x, i, 1))}
                      aria-label={t("moveDown")}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={lessons.length === 1}
                      onClick={() => setLessons((x) => x.filter((y) => y.key !== l.key))}
                      aria-label={t("removeLesson")}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </div>
                <div className="mt-3 flex flex-col gap-3">
                  <Field id={`${l.key}-title`} label={t("lessonTitle")}>
                    <Input
                      value={l.title}
                      maxLength={160}
                      required
                      onChange={(e) => patchLesson(l.key, { title: e.target.value })}
                    />
                  </Field>
                  <Field id={`${l.key}-body`} label={t("lessonBody")} hint={t("formattingHelp")}>
                    <Textarea
                      value={l.body}
                      maxLength={50000}
                      className="min-h-40 font-mono text-sm"
                      onChange={(e) => patchLesson(l.key, { body: e.target.value })}
                    />
                  </Field>
                </div>
              </li>
            ))}
          </ol>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={lessons.length >= 50}
            onClick={() => setLessons((x) => [...x, { key: newKey(), title: "", body: "" }])}
          >
            <Plus aria-hidden />
            {t("addLesson")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("quizTitle")}</CardTitle>
          <CardDescription>{t("quizDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ol className="flex flex-col gap-3">
            {questions.map((q, i) => (
              <li key={q.key} className="border-border bg-background rounded-md border p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-sm font-semibold">
                    {t("questionNumber", { number: i + 1 })}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setQuestions((x) => x.filter((y) => y.key !== q.key))}
                    aria-label={t("removeQuestion")}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
                <div className="mt-3 flex flex-col gap-3">
                  <Field id={`${q.key}-prompt`} label={t("prompt")}>
                    <Input
                      value={q.prompt}
                      maxLength={500}
                      required
                      onChange={(e) => patchQuestion(q.key, { prompt: e.target.value })}
                    />
                  </Field>
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-1 text-sm font-medium">{t("options")}</legend>
                    {q.options.map((o, oi) => (
                      <div key={oi} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={`${q.key}-correct`}
                          checked={q.correct === oi}
                          onChange={() => patchQuestion(q.key, { correct: oi })}
                          className="accent-primary size-5 shrink-0"
                          aria-label={t("markCorrect", { number: oi + 1 })}
                        />
                        <Input
                          value={o}
                          maxLength={200}
                          required
                          aria-label={t("optionNumber", { number: oi + 1 })}
                          onChange={(e) =>
                            patchQuestion(q.key, {
                              options: q.options.map((x, xi) => (xi === oi ? e.target.value : x)),
                            })
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={q.options.length <= 2}
                          aria-label={t("removeOption", { number: oi + 1 })}
                          onClick={() =>
                            patchQuestion(q.key, {
                              options: q.options.filter((_, xi) => xi !== oi),
                              correct:
                                q.correct === oi ? 0 : q.correct > oi ? q.correct - 1 : q.correct,
                            })
                          }
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </div>
                    ))}
                    <p className="text-muted-foreground text-sm">{t("correctHint")}</p>
                    {q.options.length < 6 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="self-start"
                        onClick={() => patchQuestion(q.key, { options: [...q.options, ""] })}
                      >
                        <Plus aria-hidden />
                        {t("addOption")}
                      </Button>
                    ) : null}
                  </fieldset>
                </div>
              </li>
            ))}
          </ol>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={questions.length >= 50}
            onClick={() =>
              setQuestions((x) => [
                ...x,
                { key: newKey(), prompt: "", options: ["", ""], correct: 0 },
              ])
            }
          >
            <Plus aria-hidden />
            {t("addQuestion")}
          </Button>
        </CardContent>
      </Card>

      <SubmitButton className="self-start">{t("save")}</SubmitButton>
    </form>
  );
}
