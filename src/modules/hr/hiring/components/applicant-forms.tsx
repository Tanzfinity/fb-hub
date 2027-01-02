"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { useKeep } from "@/components/forms/use-keep";
import { SubmitButton } from "@/components/forms/submit-button";
import { FormError } from "@/components/forms/form-error";
import { useKeptForm } from "@/components/forms/use-kept-form";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import {
  addApplicant,
  addNote,
  deleteApplicant,
  giveScores,
  hire,
  holdApplicant,
  makeOffer,
  moveApplicant,
  openApplicantFile,
  saveInterview,
  takeBackOffer,
  worksHere,
} from "../actions";
import { MOVES, SOURCES, type Applicant, type Interview, type Named } from "../shared";
import { useApprovedPay } from "./offer-pay";

export type At = { orgSlug: string; applicantId: string; seen: number };
type Action = (state: ActionResult, fd: FormData) => Promise<ActionResult>;

function Ids({ orgSlug, applicantId, seen }: At) {
  return (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="applicantId" value={applicantId} />
      <input type="hidden" name="seen" value={seen} />
    </>
  );
}
const asking =
  (action: Action, ask: string): Action =>
  async (state, fd) =>
    window.confirm(ask) ? action(state, fd) : {};

export function AddApplicantForm({
  orgSlug,
  vacancies,
  chosen,
}: {
  orgSlug: string;
  vacancies: Named[];
  chosen: string;
}) {
  const t = useTranslations("hr.hiring");
  const [source, setSource] = useState("");
  return (
    <ActionForm action={addApplicant} className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="add-vacancy" label={t("add.vacancy")}>
          <Select name="vacancy" required defaultValue={chosen}>
            {vacancies.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="add-name" label={t("add.name")}>
          <Input name="name" required maxLength={80} autoComplete="off" />
        </Field>
        <Field id="add-email" label={t("add.email")} hint={t("add.contactHint")}>
          <Input name="email" type="email" maxLength={200} autoComplete="off" />
        </Field>
        <Field id="add-phone" label={t("add.phone")}>
          <Input name="phone" type="tel" maxLength={30} autoComplete="off" />
        </Field>
        <Field id="add-source" label={t("add.source")}>
          <Select name="source" required value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">{t("add.choose")}</option>
            {SOURCES.filter((s) => s !== "job_page").map((s) => (
              <option key={s} value={s}>
                {t(`sources.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        {source === "college" ? (
          <Field id="add-source-name" label={t("add.college")}>
            <Input name="sourceName" maxLength={80} autoComplete="off" />
          </Field>
        ) : null}
      </div>
      <p className="text-muted-foreground text-sm">{t("add.privacy")}</p>
      <SubmitButton className="self-start max-md:w-full">{t("add.save")}</SubmitButton>
    </ActionForm>
  );
}

/** Where the applicant goes next: one press for each column, and "Not this time" with a reason. */
export function MoveForms({ at, stage }: { at: At; stage: Applicant["stage"] }) {
  const t = useTranslations("hr.hiring");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        {MOVES.filter((m) => m !== stage).map((m) => (
          <ActionForm key={m} action={moveApplicant}>
            <Ids {...at} />
            <input type="hidden" name="stage" value={m} />
            <SubmitButton size="md" variant="secondary">
              {t("person.moveTo", { stage: t(`stages.${m}`) })}
            </SubmitButton>
          </ActionForm>
        ))}
      </div>
    </div>
  );
}

export function NoForm({ at }: { at: At }) {
  const t = useTranslations("hr.hiring.person");
  return (
    <ActionForm action={moveApplicant} className="md:max-w-3xl">
      <Ids {...at} />
      <Field id="no-stage" label={t("noWhat")}>
        <Select name="stage" defaultValue="not_this_time">
          <option value="not_this_time">{t("noUs")}</option>
          <option value="withdrew">{t("noThem")}</option>
        </Select>
      </Field>
      <Field id="no-reason" label={t("noReason")} hint={t("noHint")}>
        <Input name="reason" maxLength={300} autoComplete="off" />
      </Field>
      <p className="text-muted-foreground text-sm">{t("noTell")}</p>
      <SubmitButton className="self-start" variant="secondary">
        {t("noSave")}
      </SubmitButton>
    </ActionForm>
  );
}

export function NoteForm({ at }: { at: At }) {
  const t = useTranslations("hr.hiring.person");
  return (
    <ActionForm action={addNote} className="md:max-w-3xl">
      <Ids {...at} />
      <Field id="note-text" label={t("noteLabel")} hint={t("noteHint")}>
        <Textarea name="text" rows={3} required maxLength={1000} />
      </Field>
      <SubmitButton className="self-start" variant="secondary">
        {t("noteAdd")}
      </SubmitButton>
    </ActionForm>
  );
}

export function InterviewForm({
  at,
  people,
  interview: i,
  today,
}: {
  at: At;
  people: Named[];
  interview?: Interview;
  today: string;
}) {
  const t = useTranslations("hr.hiring.interview");
  const id = `interview-${i?.id ?? "new"}`;
  const chosen = new Set(i?.people.map((p) => p.membership_id));
  return (
    <div className="flex flex-col gap-4">
      <ActionForm action={saveInterview} className="md:max-w-3xl">
        <Ids {...at} />
        <input type="hidden" name="interview" value={i?.id ?? ""} />
        <input type="hidden" name="interviewSeen" value={i?.version ?? ""} />
        <div className="grid gap-4 md:grid-cols-3">
          <Field id={`${id}-on`} label={t("on")}>
            <Input name="on" type="date" required defaultValue={i?.on_date ?? today} />
          </Field>
          <Field id={`${id}-at`} label={t("at")}>
            <Input name="at" type="time" required defaultValue={i?.at_time ?? ""} />
          </Field>
          <Field id={`${id}-place`} label={t("where")}>
            <Input name="place" maxLength={200} defaultValue={i?.place ?? ""} />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold">{t("who")}</legend>
          <p className="text-muted-foreground text-sm">{t("whoHint")}</p>
          <div className="grid gap-2 md:grid-cols-2">
            {people.map((p) => (
              <CheckboxTile
                key={p.id}
                name="people"
                value={p.id}
                label={p.name}
                defaultChecked={chosen.has(p.id)}
              />
            ))}
          </div>
        </fieldset>
        <p className="text-muted-foreground text-sm">{t("tell")}</p>
        <SubmitButton className="self-start">{t(i ? "save" : "plan")}</SubmitButton>
      </ActionForm>
      {i ? (
        <ActionForm action={asking(saveInterview, t("cancelAsk"))}>
          <Ids {...at} />
          <input type="hidden" name="interview" value={i.id} />
          <input type="hidden" name="interviewSeen" value={i.version} />
          <input type="hidden" name="cancel" value="on" />
          <SubmitButton className="self-start" variant="secondary">
            {t("cancel")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </div>
  );
}

/** Your own scores for each line, once. Taventra adds nothing up. */
export function ScoreForm({
  orgSlug,
  interviewId,
  questions,
}: {
  orgSlug: string;
  interviewId: string;
  questions: string[];
}) {
  const t = useTranslations("hr.hiring.scores");
  const id = `score-${interviewId}`;
  return (
    <ActionForm action={asking(giveScores, t("ask"))}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="interview" value={interviewId} />
      {questions.length ? <p className="text-sm">{t("scale")}</p> : null}
      {questions.map((q, i) => (
        <fieldset key={i} className="border-border flex flex-col gap-3 border-b pb-4">
          <legend className="mb-2 font-semibold break-words">{q}</legend>
          <input type="hidden" name="question" value={q} />
          <div className="flex flex-wrap gap-2">
            {["1", "2", "3", "4", "5"].map((n) => (
              <label
                key={n}
                className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex size-12 cursor-pointer items-center justify-center rounded-sm border-[1.5px] font-bold has-focus-visible:outline-2"
              >
                <input type="radio" name={`score-${i}`} value={n} className="sr-only" />
                {n}
              </label>
            ))}
          </div>
          <Field id={`${id}-note-${i}`} label={t("note")}>
            <Input name={`note-${i}`} maxLength={500} autoComplete="off" />
          </Field>
        </fieldset>
      ))}
      <Field id={`${id}-note`} label={t("overall")} hint={t("overallHint")}>
        <Textarea name="note" rows={3} maxLength={1000} />
      </Field>
      <p className="text-muted-foreground text-sm">{t("once")}</p>
      <SubmitButton className="self-start max-md:w-full">{t("give")}</SubmitButton>
    </ActionForm>
  );
}

export function OfferForm({ at, a }: { at: At; a: Applicant }) {
  const t = useTranslations("hr.hiring.offer");
  const tv = useTranslations("hr.hiring.vacancies");
  const approved = useApprovedPay();
  const pence = a.offer?.pay_pence ?? a.pay_from_pence;
  return (
    <ActionForm action={makeOffer} className="md:max-w-3xl">
      <Ids {...at} />
      <div className="grid gap-4 md:grid-cols-3">
        <Field id="offer-pay" label={t("pay")}>
          <Input
            name="pay"
            required
            inputMode="decimal"
            defaultValue={pence ? (pence / 100).toFixed(2) : ""}
          />
        </Field>
        <Field id="offer-per" label={tv("payPer")}>
          <Select name="payPer" defaultValue={a.offer?.pay_per ?? a.pay_per}>
            <option value="hour">{tv("per.hour")}</option>
            <option value="year">{tv("per.year")}</option>
          </Select>
        </Field>
        <Field id="offer-start" label={t("starts")}>
          <Input
            name="startsOn"
            type="date"
            required
            min={a.today}
            defaultValue={a.offer?.starts_on ?? ""}
          />
        </Field>
      </div>
      <p className="text-muted-foreground text-sm">
        {a.approved_pay ? `${t("above", { pay: approved(a.approved_pay) })} ` : ""}
        {t("tell")}
      </p>
      <SubmitButton className="self-start">{t(a.offer ? "change" : "save")}</SubmitButton>
    </ActionForm>
  );
}

export function TakeBackOffer({ at }: { at: At }) {
  const t = useTranslations("hr.hiring.offer");
  return (
    <ActionForm action={asking(takeBackOffer, t("backAsk"))}>
      <Ids {...at} />
      <SubmitButton className="self-start" variant="secondary">
        {t("back")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Makes the invitation and shows its link once. Nothing is sent to anybody. */
export function HireForm({
  at,
  email,
  roles,
  again,
  inside,
}: {
  at: At;
  email: string | null;
  roles: Named[];
  /** Hired already: this makes a new link in place of the old one. */
  again?: boolean;
  /** Works here already: no invitation. */
  inside?: string;
}) {
  const t = useTranslations("hr.hiring.hire");
  const { state, formAction, formRef } = useKeptForm<ActionResult>(hire, {});
  const [copied, setCopied] = useState(false);
  if (state.status === "success" && state.link)
    return (
      <div className="flex flex-col gap-3" role="status">
        <p className="font-semibold">{state.message}</p>
        <p className="text-muted-foreground text-sm">{t("linkHelp")}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            readOnly
            value={state.link}
            aria-label={t("linkLabel")}
            onFocus={(e) => e.currentTarget.select()}
            className="font-mono text-sm"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              navigator.clipboard.writeText(state.link!).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
          >
            {t(copied ? "copied" : "copy")}
          </Button>
        </div>
      </div>
    );
  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4 md:max-w-3xl">
      {state.status === "error" && state.message ? (
        <FormError key={state.at}>{state.message}</FormError>
      ) : null}
      {state.status === "success" ? <Alert tone="success">{state.message}</Alert> : null}
      <Ids {...at} />
      {again ? <input type="hidden" name="again" value="on" /> : null}
      {inside ? (
        <p className="text-sm">{t("insideHint", { name: inside })}</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Field id="hire-email" label={t("email")}>
              <Input
                name="email"
                type="email"
                required
                maxLength={200}
                autoComplete="off"
                defaultValue={email ?? ""}
              />
            </Field>
            <Field id="hire-role" label={t("role")} hint={t("roleHint")}>
              <Select name="role" required={!again} defaultValue="">
                <option value="">{t(again ? "sameRole" : "chooseRole")}</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="text-muted-foreground text-sm">{t("nothingSent")}</p>
        </>
      )}
      <SubmitButton className="self-start">{t(again ? "newLink" : "hired")}</SubmitButton>
    </form>
  );
}

/** Same name or address as somebody here: a person says whether it is them. */
export function WorksHereForm({ at, person }: { at: At; person: Named }) {
  const t = useTranslations("hr.hiring.maybe");
  const button = (same: "yes" | "no") => (
    <ActionForm action={worksHere}>
      <Ids {...at} />
      <input type="hidden" name="membershipId" value={person.id} />
      <input type="hidden" name="same" value={same} />
      <SubmitButton size="md" variant="secondary">
        <span>
          {t(same)}
          <span className="sr-only">, {person.name}</span>
        </span>
      </SubmitButton>
    </ActionForm>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {button("yes")}
      {button("no")}
    </div>
  );
}

export function HoldForm({ at, held }: { at: At; held: boolean }) {
  const t = useTranslations("hr.hiring.keep");
  return (
    <ActionForm action={holdApplicant} className="md:max-w-3xl">
      <Ids {...at} />
      {held ? (
        <input type="hidden" name="reason" value="" />
      ) : (
        <Field id="hold-reason" label={t("reason")} hint={t("reasonHint")}>
          <Input name="reason" required minLength={3} maxLength={300} autoComplete="off" />
        </Field>
      )}
      <SubmitButton className="self-start" variant="secondary">
        {t(held ? "release" : "hold")}
      </SubmitButton>
    </ActionForm>
  );
}

export function DeleteApplicant({ at }: { at: At }) {
  const t = useTranslations("hr.hiring.keep");
  return (
    <ActionForm action={asking(deleteApplicant, t("deleteAsk"))}>
      <Ids {...at} />
      <SubmitButton className="self-start" variant="secondary">
        {t("delete")}
      </SubmitButton>
    </ActionForm>
  );
}

export function OpenFile({ orgSlug, id }: { orgSlug: string; id: string }) {
  const t = useTranslations("hr.hiring.person");
  const keep = useKeep();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-start gap-2">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button
        type="button"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await keep(() => openApplicantFile(orgSlug, id), { repeatable: true });
            if (r.status === "success" && r.value) window.location.assign(r.value);
            else setError(r.message || t("fileFailed"));
          })
        }
      >
        {t("file")}
      </Button>
      <p className="text-muted-foreground text-sm">{t("fileHint")}</p>
    </div>
  );
}
