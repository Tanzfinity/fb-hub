"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { addDays } from "@/core/time";
import { newProof, type Proof } from "@/core/visitor/proof";
import {
  applicationErrors,
  fileProblem,
  type ApplicationField,
  type ApplyError,
  type JobAdvert,
  type PublicJobPage,
} from "../page-text";
import { applyAction, challengeAction } from "../public-actions";
import { payRange, SOURCES } from "../shared";

const EMPTY = {
  name: "",
  email: "",
  phone: "",
  rightToWork: "" as "" | "yes" | "no",
  startOn: "",
  source: "" as "" | (typeof SOURCES)[number],
  sourceName: "",
  keep: false,
};
type Values = typeof EMPTY;
type Sent = { token: string; job: string; file: "none" | "sent" | "failed" };
const ask = () => newProof(challengeAction, new AbortController().signal).catch(() => null);

/** The open jobs, and the form for the one that somebody chooses. */
export function ApplyForm({
  slug,
  page,
  today,
  fileUrl,
}: {
  slug: string;
  page: PublicJobPage;
  today: string;
  fileUrl: string;
}) {
  const t = useTranslations("jobPage");
  const [job, setJob] = useState<JobAdvert | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);

  if (sent) return <SentNote sent={sent} />;
  if (job)
    return (
      <Form
        slug={slug}
        page={page}
        job={job}
        today={today}
        fileUrl={fileUrl}
        onBack={() => setJob(null)}
        onSent={setSent}
      />
    );
  return (
    <div className="flex flex-col gap-5">
      {page.demo ? <Alert live={false}>{t("demo")}</Alert> : null}
      {page.text ? <p className="break-words whitespace-pre-line">{page.text}</p> : null}
      {page.vacancies.length === 0 ? <Alert live={false}>{t("none")}</Alert> : null}
      <ul className="flex flex-col gap-4">
        {page.vacancies.map((v) => (
          <li
            key={v.id}
            className="border-border bg-surface flex flex-col gap-3 rounded-(--radius-box) border p-5"
          >
            <Advert job={v} />
            <Button type="button" className="self-start" onClick={() => setJob(v)}>
              {t("apply")}
              <span className="sr-only">: {v.job}</span>
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        {t("questions")}{" "}
        <a
          href={`tel:${page.phone.replace(/[^0-9+]/g, "")}`}
          className="text-accent-text font-semibold underline underline-offset-4"
        >
          {page.phone}
        </a>
      </p>
    </div>
  );
}

function Advert({ job }: { job: JobAdvert }) {
  const t = useTranslations("jobPage");
  const pay = payRange(job);
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-xl font-bold break-words">{job.job}</h2>
      <p className="break-words">
        {[
          job.place,
          job.places > 1 ? t("places", { count: job.places }) : null,
          job.hours || null,
          pay && job.pay_per ? t(`pay.${job.pay_per}`, { pay }) : null,
        ]
          .filter(Boolean)
          .join(", ")}
      </p>
      {job.about ? <p className="break-words whitespace-pre-line">{job.about}</p> : null}
    </div>
  );
}

function Form({
  slug,
  page,
  job,
  today,
  fileUrl,
  onBack,
  onSent,
}: {
  slug: string;
  page: PublicJobPage;
  job: JobAdvert;
  today: string;
  fileUrl: string;
  onBack: () => void;
  onSent: (sent: Sent) => void;
}) {
  const t = useTranslations("jobPage");
  const [values, setValues] = useState(EMPTY);
  const [answers, setAnswers] = useState<string[]>(page.questions.map(() => ""));
  const [file, setFile] = useState<File | null>(null);
  const [wrong, setWrong] = useState<ApplicationField[]>([]);
  const [fileWrong, setFileWrong] = useState<"size" | "type" | null>(null);
  const [error, setError] = useState<ApplyError | null>(null);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const proof = useRef<Promise<Proof | null> | null>(null);
  useEffect(() => heading.current?.focus(), []);
  // The form check is worked out while the visitor types, from the first field they open.
  const start = () => void (proof.current ??= ask());

  async function submit() {
    if (sending) return;
    const bad = applicationErrors({ ...values, answers }, today);
    const badFile = file ? fileProblem(file) : null;
    setWrong(bad);
    setFileWrong(badFile);
    if (bad.length || badFile) {
      box.current?.querySelector<HTMLElement>(`[name="${bad[0] ?? "file"}"]`)?.focus();
      return;
    }
    setSending(true);
    setError(null);
    const answer = await (proof.current ??= ask());
    const result = answer
      ? await applyAction({
          slug,
          vacancy: job.id,
          ...values,
          answers,
          questions: page.questions,
          months: page.months,
          file: file !== null,
          ...answer,
        }).catch(() => ({ ok: false, error: "generic" }) as const)
      : ({ ok: false, error: "generic" } as const);
    // each check works once, refused or not: the next press works out a new one
    proof.current = null;
    if (!result.ok) {
      setSending(false);
      setError(result.error);
      return;
    }
    let outcome: Sent["file"] = "none";
    if (file && result.ticket) {
      const stored = await fetch(fileUrl, {
        method: "POST",
        headers: { "content-type": "application/pdf", "x-file-ticket": result.ticket },
        body: file,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      }).catch(() => null);
      outcome = stored?.ok ? "sent" : "failed";
    }
    onSent({ token: result.token, job: job.job, file: outcome });
  }

  const set = <K extends keyof Values>(name: K, value: Values[K]) =>
    setValues((v) => ({ ...v, [name]: value }));
  const about = (name: ApplicationField, hint?: string) => ({
    id: `job-${name}`,
    label: t(`fields.${name}`),
    hint,
    error: wrong.includes(name) ? t(`wrong.${name}`) : undefined,
  });
  type TextField = "name" | "email" | "phone" | "startOn" | "sourceName";
  const text = (name: TextField, rest: React.ComponentProps<typeof Input>, hint?: string) => (
    <Field {...about(name, hint)}>
      <Input
        name={name}
        value={values[name]}
        onChange={(e) => set(name, e.target.value)}
        {...rest}
      />
    </Field>
  );

  return (
    <div className="flex flex-col gap-5">
      <div ref={heading} tabIndex={-1} className="outline-none">
        <Advert job={job} />
      </div>
      <Button type="button" variant="secondary" className="self-start" onClick={onBack}>
        {t("back")}
      </Button>
      {page.demo ? <Alert live={false}>{t("demo")}</Alert> : null}
      <form
        ref={box}
        noValidate
        className="flex flex-col gap-6"
        onFocus={start}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-lg font-bold">{t("youTitle")}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("name", { autoComplete: "name", maxLength: 80, required: true })}
            {text("startOn", { type: "date", min: today, max: addDays(today, 366) })}
            {text(
              "email",
              { type: "email", autoComplete: "email", maxLength: 200 },
              t("contactHint"),
            )}
            {text("phone", { type: "tel", autoComplete: "tel", maxLength: 30 })}
          </div>
          <Field {...about("rightToWork", t("rightToWorkHint"))}>
            <Select
              name="rightToWork"
              required
              value={values.rightToWork}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                set("rightToWork", e.target.value as Values["rightToWork"])
              }
            >
              <option value="">{t("choose")}</option>
              <option value="yes">{t("yes")}</option>
              <option value="no">{t("no")}</option>
            </Select>
          </Field>
        </fieldset>
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-lg font-bold">{t("workTitle")}</legend>
          <p className="text-muted-foreground text-sm">{t("noPrivate")}</p>
          {page.questions.map((q, i) => (
            <Field key={i} id={`job-answer-${i}`} label={q}>
              <Textarea
                name={`answer-${i}`}
                rows={3}
                maxLength={1000}
                value={answers[i]}
                onChange={(e) => setAnswers((a) => a.map((x, n) => (n === i ? e.target.value : x)))}
              />
            </Field>
          ))}
          <Field
            id="job-file"
            label={t("file")}
            hint={t("fileHint")}
            error={fileWrong ? t(`fileWrong.${fileWrong}`) : undefined}
          >
            <Input
              name="file"
              type="file"
              accept="application/pdf,.pdf"
              className="py-2.5"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setFileWrong(null);
              }}
            />
          </Field>
          <Field {...about("source")}>
            <Select
              name="source"
              required
              value={values.source}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                set("source", e.target.value as Values["source"])
              }
            >
              <option value="">{t("choose")}</option>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {t(`sources.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          {values.source === "college" ? text("sourceName", { maxLength: 80 }) : null}
        </fieldset>
        <section className="flex flex-col gap-2 text-sm" aria-labelledby="job-privacy">
          <h3 id="job-privacy" className="text-base font-bold">
            {t("privacyTitle")}
          </h3>
          <p>{t("privacyWho", { business: page.business })}</p>
          <p>{t("privacyKept", { months: page.months })}</p>
          <p>{t("privacyPerson")}</p>
          <p>
            <a
              href={page.privacy_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent-text underline underline-offset-4"
            >
              {t("privacyLink", { business: page.business })}
              <span className="sr-only"> ({t("newTab")})</span>
            </a>
          </p>
          <label className="flex min-h-11 items-center gap-2 font-semibold">
            <input
              data-controlled={values.keep}
              type="checkbox"
              name="keep"
              checked={values.keep}
              onChange={(e) => set("keep", e.target.checked)}
              className="size-5 shrink-0"
            />
            {t("keep")}
          </label>
        </section>
        {/* beside the button, so that it is in view on a phone */}
        {error ? <Alert tone="danger">{t(`errors.${error}`, { phone: page.phone })}</Alert> : null}
        <Button type="submit" size="lg" className="self-start" aria-disabled={sending || undefined}>
          {sending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {sending ? t("sending") : t("send")}
        </Button>
      </form>
    </div>
  );
}

/** After sending: the private link, once. No email goes out. */
function SentNote({ sent }: { sent: Sent }) {
  const t = useTranslations("jobPage.sent");
  const heading = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => heading.current?.focus(), []);
  const link = `${window.location.origin}/jobs/application#${sent.token}`;
  return (
    <div className="flex flex-col gap-4">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
        {t("title", { job: sent.job })}
      </h2>
      {sent.file === "failed" ? <Alert tone="warning">{t("fileFailed")}</Alert> : null}
      <p>{t("body")}</p>
      <Field id="job-link" label={t("link")} hint={t("linkHint")}>
        <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          onClick={() =>
            navigator.clipboard.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? t("copied") : t("copy")}
        </Button>
        <Button asChild variant="secondary">
          <a href={link} rel="noreferrer">
            {t("open")}
          </a>
        </Button>
      </div>
    </div>
  );
}
