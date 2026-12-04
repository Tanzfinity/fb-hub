"use client";

import { useActionState, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";
import { BookOpen, CheckCircle2, Loader2, Send, ShieldAlert, Sparkles } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import type { ActionResult } from "@/core/action-result";
import { MAX_QUESTION, type Answer } from "../constants";

type Asked = { question: string; answer: Answer; at: number };

/**
 * The question box and the answers given in this visit (newest first). Answers are not
 * stored in the browser; the request log on the server keeps the questions for 90 days.
 */
export function AskPanel({
  orgSlug,
  kind,
  ask,
  createTask,
  examples,
}: {
  orgSlug: string;
  kind: "sop" | "copilot";
  ask: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  createTask?: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  examples: string[];
}) {
  const t = useTranslations("assistant");
  const [history, setHistory] = useState<Asked[]>([]);
  const [question, setQuestion] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  const [state, action] = useActionState(async (prev: ActionResult, fd: FormData) => {
    const result = await ask(prev, fd);
    if (result.status === "success" && result.data) {
      const asked = String(fd.get("question") ?? "");
      setHistory((h) =>
        [{ question: asked, answer: result.data as Answer, at: Date.now() }, ...h].slice(0, 10),
      );
      setQuestion("");
    }
    return result;
  }, {} as ActionResult);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <form ref={formRef} action={action} className="flex flex-col gap-3">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <Label htmlFor={`ask-${kind}`}>
              {kind === "sop" ? t("sop.label") : t("copilot.label")}
            </Label>
            <Textarea
              id={`ask-${kind}`}
              name="question"
              required
              minLength={2}
              maxLength={MAX_QUESTION}
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && question.trim().length >= 2) {
                  e.preventDefault();
                  formRef.current?.requestSubmit();
                }
              }}
              placeholder={kind === "sop" ? t("sop.placeholder") : t("copilot.placeholder")}
              aria-describedby={`ask-${kind}-hint`}
            />
            <p id={`ask-${kind}-hint`} className="text-muted-foreground text-sm">
              {t("enterHint", { max: MAX_QUESTION })}
            </p>
            {state.status === "error" && state.message ? (
              <Alert tone="danger" key={state.at}>
                {state.message}
              </Alert>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <AskButton label={t("ask")} />
            </div>
          </form>
          {examples.length ? (
            <div className="flex flex-col gap-2">
              <span className="text-muted-foreground text-sm">{t("tryAsking")}</span>
              <div className="flex flex-wrap gap-2">
                {examples.map((ex) => (
                  <Button
                    key={ex}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setQuestion(ex)}
                  >
                    {ex}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div aria-live="polite" className="flex flex-col gap-4">
        {history.map((h) => (
          <AnswerCard key={h.at} asked={h} orgSlug={orgSlug} createTask={createTask} />
        ))}
      </div>
    </div>
  );
}

function AskButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} aria-busy={pending}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
      {label}
    </Button>
  );
}

function AnswerCard({
  asked,
  orgSlug,
  createTask,
}: {
  asked: Asked;
  orgSlug: string;
  createTask?: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
}) {
  const t = useTranslations("assistant");
  const a = asked.answer;
  const safety = a.outcome === "safety";
  return (
    <Card className={safety ? "border-warning/40" : undefined}>
      <CardContent className="flex flex-col gap-4 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="font-medium">{asked.question}</p>
          <Badge tone={a.mode === "live" ? "info" : "neutral"}>
            {a.mode === "live" ? t("modeLive") : t("modePractice")}
          </Badge>
        </div>

        {safety ? (
          <Alert tone="warning" title={t("safety.title")}>
            {a.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </Alert>
        ) : (
          <div className="flex flex-col gap-2">
            {a.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        )}

        {a.sections.map((s, i) => (
          <section key={i} className="bg-muted/40 flex flex-col gap-2 rounded-md p-4">
            {s.heading ? <h3 className="font-semibold">{s.heading}</h3> : null}
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {s.lines.map((line, j) => (
                <li key={j}>{line}</li>
              ))}
            </ul>
          </section>
        ))}

        {a.suggestions.length ? (
          <section className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 font-semibold">
              <Sparkles className="size-4" aria-hidden />
              {t("suggested.heading")}
            </h3>
            <p className="text-muted-foreground text-sm">
              {a.automation === "routine" ? t("suggested.routineHint") : t("suggested.draftHint")}
            </p>
            <ul className="flex flex-col gap-2">
              {a.suggestions.map((s) => (
                <li
                  key={s.key}
                  className="border-border flex flex-wrap items-center gap-3 rounded-md border p-3"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{s.title}</span>
                    {s.detail ? (
                      <span className="text-muted-foreground text-sm">{s.detail}</span>
                    ) : null}
                  </div>
                  {a.automation === "routine" ? (
                    s.taskId ? (
                      <Link
                        className="text-success flex items-center gap-1 text-sm underline"
                        href={`/app/${orgSlug}/tasks/${s.taskId}`}
                      >
                        <CheckCircle2 className="size-4" aria-hidden />
                        {t("suggested.created")}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground text-sm">
                        {t("suggested.alreadyOpen")}
                      </span>
                    )
                  ) : createTask ? (
                    <CreateTaskButton
                      orgSlug={orgSlug}
                      title={s.title}
                      detail={s.detail}
                      createTask={createTask}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {a.sources.length ? (
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground text-sm">{t("sources")}</span>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {a.sources.map((s) => (
                <li key={s.href}>
                  <Link className="flex items-center gap-1 text-sm underline" href={s.href}>
                    {safety ? (
                      <ShieldAlert className="size-4" aria-hidden />
                    ) : (
                      <BookOpen className="size-4" aria-hidden />
                    )}
                    {s.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-muted-foreground text-xs">
          {a.kind === "sop" ? t("disclaimerSop") : t("disclaimerCopilot")}
        </p>
      </CardContent>
    </Card>
  );
}

function CreateTaskButton({
  orgSlug,
  title,
  detail,
  createTask,
}: {
  orgSlug: string;
  title: string;
  detail: string | null;
  createTask: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
}) {
  const t = useTranslations("assistant");
  const [done, setDone] = useState(false);
  if (done) {
    return (
      <span className="text-success flex items-center gap-1 text-sm">
        <CheckCircle2 className="size-4" aria-hidden />
        {t("suggested.created")}
      </span>
    );
  }
  return (
    <ActionForm action={createTask} className="gap-2" onSuccess={() => setDone(true)}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="title" value={title} />
      <input type="hidden" name="detail" value={detail ?? ""} />
      <SubmitButton size="sm" variant="secondary">
        {t("suggested.create")}
      </SubmitButton>
    </ActionForm>
  );
}
