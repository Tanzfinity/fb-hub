"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { LockKeyhole } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { consultDecideAction, consultEnterAction, consultOpenAction } from "../actions";
import { isIdle } from "../diary";
import { DECISIONS, type ConsultQuestion } from "../schemas";

type View = {
  questions: ConsultQuestion[];
  answers: Record<string, boolean | string | null> | null;
  decision: (typeof DECISIONS)[number] | null;
  note: string | null;
  entered_at: string | null;
  decided_at: string | null;
};

/**
 * The protected consultation. Nothing is fetched until the person asks; the answers are kept
 * in this component only, and dropped on "Close" or after `idleMinutes` with no typing or
 * clicking. The server checks spa.consult and two-step sign-in on every call.
 */
export function ConsultPanel({
  orgSlug,
  appointmentId,
  idleMinutes,
  enabled,
}: {
  orgSlug: string;
  appointmentId: string;
  idleMinutes: number;
  /** False while consultations are switched off: answers can be read, not entered or decided. */
  enabled: boolean;
}) {
  const t = useTranslations("spa.consult");
  const [view, setView] = useState<View | null>(null);
  const lastInput = useRef(0);
  const {
    state: openState,
    formAction: openAction,
    formRef: openRef,
  } = useKeptForm(async (_: ActionResult, fd: FormData): Promise<ActionResult> => {
    const r = await consultOpenAction({}, fd);
    if (r.status === "success" && r.data) {
      lastInput.current = Date.now();
      setView(r.data as View);
    }
    return { status: r.status, message: r.status === "error" ? r.message : undefined, at: r.at };
  }, {});
  const close = () => setView(null);
  const afterSave = async (
    action: (s: ActionResult, fd: FormData) => Promise<ActionResult>,
    fd: FormData,
  ): Promise<ActionResult> => {
    const r = await action({}, fd);
    if (r.status === "success") setView(null);
    return { status: r.status, message: r.message, at: r.at };
  };
  const {
    state: enterState,
    formAction: enterAction,
    formRef: enterRef,
  } = useKeptForm<ActionResult>(
    (_: ActionResult, fd: FormData) => afterSave(consultEnterAction, fd),
    {},
  );
  const {
    state: decideState,
    formAction: decideAction,
    formRef: decideRef,
  } = useKeptForm<ActionResult>(
    (_: ActionResult, fd: FormData) => afterSave(consultDecideAction, fd),
    {},
  );

  useEffect(() => {
    if (!view) return;
    const touch = () => {
      lastInput.current = Date.now();
    };
    window.addEventListener("keydown", touch);
    window.addEventListener("pointerdown", touch);
    const timer = window.setInterval(() => {
      if (isIdle(lastInput.current, Date.now(), idleMinutes)) setView(null);
    }, 15_000);
    return () => {
      window.removeEventListener("keydown", touch);
      window.removeEventListener("pointerdown", touch);
      window.clearInterval(timer);
    };
  }, [view, idleMinutes]);

  const notice = [enterState, decideState].find((s) => s.status && s.message);

  if (!view) {
    return (
      <div className="flex flex-col gap-3">
        {notice ? (
          <Alert tone={notice.status === "error" ? "danger" : "success"} key={notice.at}>
            {notice.message}
          </Alert>
        ) : null}
        {openState.status === "error" && openState.message ? (
          <Alert tone="danger" key={openState.at}>
            {openState.message}
          </Alert>
        ) : null}
        <form ref={openRef} action={openAction}>
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="appointmentId" value={appointmentId} />
          <SubmitButton size="md">
            <LockKeyhole className="size-4" aria-hidden />
            {t("open")}
          </SubmitButton>
        </form>
        <p className="text-muted-foreground text-sm">{t("idleHint", { minutes: idleMinutes })}</p>
      </div>
    );
  }

  const decided = Boolean(view.decision);
  const answers = view.answers ?? {};
  return (
    <div className="flex flex-col gap-4">
      {decided ? (
        <dl className="grid gap-3 text-sm">
          {view.questions.map((q) => (
            <div key={q.id}>
              <dt className="font-semibold">{q.text}</dt>
              <dd className="text-muted-foreground">{answerText(answers[q.id], t)}</dd>
            </div>
          ))}
          <div>
            <dt className="font-semibold">{t("decision")}</dt>
            <dd>{t(`decisions.${view.decision}` as never)}</dd>
          </div>
          {view.note ? (
            <div>
              <dt className="font-semibold">{t("note")}</dt>
              <dd className="whitespace-pre-wrap">{view.note}</dd>
            </div>
          ) : null}
        </dl>
      ) : enabled ? (
        <>
          <form ref={enterRef} action={enterAction} className="flex flex-col gap-4">
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="appointmentId" value={appointmentId} />
            {view.questions.map((q) =>
              q.type === "yes_no" ? (
                <fieldset key={q.id} className="flex flex-col gap-2">
                  <legend className="text-sm font-semibold">{q.text}</legend>
                  <div className="flex gap-4">
                    {(["yes", "no"] as const).map((v) => (
                      <label key={v} className="flex min-h-11 items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name={`yn:${q.id}`}
                          value={v}
                          defaultChecked={answers[q.id] === (v === "yes")}
                        />
                        {t(v)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : (
                <Field key={q.id} id={`spa-q-${q.id}`} label={q.text}>
                  <Textarea
                    name={`tx:${q.id}`}
                    rows={2}
                    maxLength={2000}
                    defaultValue={typeof answers[q.id] === "string" ? String(answers[q.id]) : ""}
                  />
                </Field>
              ),
            )}
            <SubmitButton size="md" variant="secondary" className="self-start">
              {t("saveAnswers")}
            </SubmitButton>
          </form>
          {view.answers ? (
            <form
              ref={decideRef}
              action={decideAction}
              className="border-border flex flex-col gap-4 border-t pt-4"
            >
              <input type="hidden" name="orgSlug" value={orgSlug} />
              <input type="hidden" name="appointmentId" value={appointmentId} />
              <Field id="spa-decision" label={t("decision")} hint={t("decisionHint")}>
                <Select name="decision" required defaultValue="">
                  <option value="" disabled>
                    {t("choose")}
                  </option>
                  {DECISIONS.map((d) => (
                    <option key={d} value={d}>
                      {t(`decisions.${d}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="spa-note" label={t("note")} optionalLabel={t("optional")}>
                <Textarea name="note" rows={3} maxLength={1000} />
              </Field>
              <SubmitButton size="md" className="self-start">
                {t("decide")}
              </SubmitButton>
            </form>
          ) : null}
        </>
      ) : (
        <Alert tone="warning">{t("offNotice")}</Alert>
      )}
      <Button type="button" variant="ghost" className="self-start" onClick={close}>
        {t("close")}
      </Button>
    </div>
  );
}

function answerText(v: boolean | string | null | undefined, t: (k: string) => string) {
  if (v === true) return t("yes");
  if (v === false) return t("no");
  if (typeof v === "string" && v.trim()) return v;
  return t("noAnswer");
}
