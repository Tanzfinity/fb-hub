"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert, Badge } from "@/components/ui/feedback";
import { Label, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import Link from "@/components/ui/link";
import type { ActionResult } from "@/core/action-result";
import { MAX_QUESTION, type Answer, type Mode } from "../constants";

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
  banner,
  mode,
  initialQuestion,
}: {
  orgSlug: string;
  kind: "sop" | "copilot";
  ask: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  createTask?: (state: ActionResult, fd: FormData) => Promise<ActionResult>;
  examples: string[];
  /** The mode note (`ModeBanner` with `pill={false}`), shown under the box heading. */
  banner?: React.ReactNode;
  /** The answer mode, shown in words at the right of the heading ("Practice mode"). */
  mode?: Mode;
  /** A question from a link (`?q=`): it fills the box and is never sent by itself. */
  initialQuestion?: string;
}) {
  const t = useTranslations("assistant");
  const [history, setHistory] = useState<Asked[]>([]);
  const [question, setQuestion] = useState((initialQuestion ?? "").slice(0, MAX_QUESTION));

  const {
    state,
    formAction: action,
    formRef,
  } = useKeptForm(async (prev: ActionResult, fd: FormData) => {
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
      <TintBox
        heading="h2"
        tone="peach"
        title={t("panelTitle")}
        aria-label={t("panelTitle")}
        count={
          mode ? (mode === "live" ? t("banner.liveTitle") : t("banner.practiceTitle")) : undefined
        }
      >
        <BoxBody>
          {banner}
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
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={kind === "sop" ? t("sop.placeholder") : t("copilot.placeholder")}
              aria-describedby={`ask-${kind}-hint`}
            />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p id={`ask-${kind}-hint`} className="text-muted-foreground text-sm">
                {t("enterHint", { max: MAX_QUESTION })}
              </p>
              <SendButton label={t("send")} />
            </div>
            {state.status === "error" && state.message ? (
              <Alert tone="danger" key={state.at}>
                {state.message}
              </Alert>
            ) : null}
          </form>
          {examples.length ? (
            <div className="flex flex-col gap-2">
              <span className="text-muted-foreground text-sm">{t("tryAsking")}</span>
              <div className="flex flex-wrap gap-x-6">
                {examples.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    className="text-accent-text focus-visible:outline-ring inline-flex min-h-11 items-center text-left font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                    onClick={() => setQuestion(ex)}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </BoxBody>
      </TintBox>

      <div aria-live="polite" className="flex flex-col gap-4">
        {history.map((h) => (
          <AnswerCard key={h.at} asked={h} orgSlug={orgSlug} createTask={createTask} />
        ))}
      </div>
    </div>
  );
}

function SendButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="min-h-11 w-full shrink-0 sm:w-auto"
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {label}
    </Button>
  );
}

export function AnswerCard({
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
    <TintBox
      heading="h2"
      tone={safety ? "peach" : "mauve"}
      title={asked.question}
      count={a.mode === "live" ? t("modeLive") : t("modePractice")}
    >
      <BoxBody>
        {safety ? (
          <Alert tone="warning" title={t("safety.title")}>
            {a.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </Alert>
        ) : (
          <div className="flex max-w-[70ch] flex-col gap-2 text-base leading-7">
            {a.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        )}

        {a.statements?.length ? <Statements answer={a} /> : null}

        {a.sections.map((s, i) => (
          <section key={i} className="flex flex-col gap-2">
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
            <h3 className="font-semibold">{t("suggested.heading")}</h3>
            <p className="text-muted-foreground text-sm">
              {a.automation === "routine" ? t("suggested.routineHint") : t("suggested.draftHint")}
            </p>
            <ul className="divide-border flex flex-col divide-y">
              {a.suggestions.map((s) => (
                <li key={s.key} className="flex flex-wrap items-center gap-3 py-2">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{s.title}</span>
                    {s.detail ? (
                      <span className="text-muted-foreground text-sm">{s.detail}</span>
                    ) : null}
                  </div>
                  {a.automation === "routine" ? (
                    s.taskId ? (
                      <Link
                        className="inline-flex min-h-11 items-center font-bold underline"
                        href={`/app/${orgSlug}/tasks/${s.taskId}`}
                      >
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
            <ul className="flex flex-wrap gap-x-6">
              {a.sources.map((s) => (
                <li key={s.id ?? s.href}>
                  <Link
                    className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                    href={s.href}
                  >
                    {s.id ? `${s.id} · ${s.title}` : s.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-muted-foreground text-sm">
          {a.kind === "sop" ? t("disclaimerSop") : t("disclaimerCopilot")}
        </p>
      </BoxBody>
    </TintBox>
  );
}

const LABEL_TONES: Record<string, "success" | "info" | "leave" | "accent" | "neutral"> = {
  verified: "success",
  calculated: "info",
  forecast: "leave",
  recommendation: "accent",
  unknown: "neutral",
};

/** AI Core answers: each statement with how it is known and the sources it cites. */
function Statements({ answer }: { answer: Answer }) {
  const t = useTranslations("aiCore");
  return (
    <section className="flex flex-col gap-2">
      {answer.fallback ? <Alert tone="info">{t("fallbackNote")}</Alert> : null}
      <ul className="flex flex-col gap-2">
        {answer.statements!.map((s, i) => (
          <li key={i} className="flex flex-wrap items-start gap-2">
            <Badge tone={LABEL_TONES[s.label] ?? "neutral"}>
              {LABEL_TONES[s.label] ? t(`labels.${s.label}`) : t("labels.unknown")}
            </Badge>
            <span className="min-w-0 flex-1">
              {s.text}
              {s.sources.length ? (
                <span className="text-muted-foreground text-sm"> ({s.sources.join(", ")})</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-sm">{t("labelHint")}</p>
    </section>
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
    return <span className="font-bold">{t("suggested.created")}</span>;
  }
  return (
    <ActionForm action={createTask} className="gap-2" onSuccess={() => setDone(true)}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="title" value={title} />
      <input type="hidden" name="detail" value={detail ?? ""} />
      <SubmitButton size="sm" variant="secondary" className="h-11">
        {t("suggested.create")}
      </SubmitButton>
    </ActionForm>
  );
}
