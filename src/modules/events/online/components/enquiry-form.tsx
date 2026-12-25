"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { addDays } from "@/core/time";
import { newProof, type Proof } from "@/core/visitor/proof";
import { EVENT_TYPES } from "../../constants";
import { challengeAction, enquireAction } from "../actions";
import { DAYS_AHEAD, enquiryErrors } from "../schemas";
import type { EnquiryError, EnquiryField, EnquiryValues, PublicForm } from "../types";

const EMPTY: EnquiryValues = {
  eventType: "",
  wantedOn: "",
  flexible: false,
  startTime: "",
  guests: "",
  name: "",
  email: "",
  phone: "",
  company: "",
  message: "",
};
const ask = () => newProof(challengeAction, new AbortController().signal).catch(() => null);

/** The whole enquiry, on the business's own page or inside its website. */
export function EnquiryForm({
  slug,
  form,
  today,
}: {
  slug: string;
  form: PublicForm;
  today: string;
}) {
  const t = useTranslations("eventEnquiry");
  const te = useTranslations("events.types");
  const [values, setValues] = useState(EMPTY);
  const [wrong, setWrong] = useState<EnquiryField[]>([]);
  const [error, setError] = useState<EnquiryError | null>(null);
  const [sending, setSending] = useState(false);
  const [ref, setRef] = useState<string | null>(null);
  const box = useRef<HTMLFormElement>(null);
  const proof = useRef<Promise<Proof | null> | null>(null);

  // The form check is worked out while the visitor types, from the first field they open: a page
  // that is only looked at asks the database for nothing.
  const start = () => void (proof.current ??= ask());

  async function submit() {
    if (sending) return;
    const bad = enquiryErrors(values, today);
    setWrong(bad);
    if (bad.length) {
      box.current?.querySelector<HTMLElement>(`[name="${bad[0]}"]`)?.focus();
      return;
    }
    setSending(true);
    setError(null);
    const answer = await (proof.current ??= ask());
    const result = answer
      ? await enquireAction({ slug, ...values, ...answer }).catch(
          () => ({ ok: false, error: "generic" }) as const,
        )
      : ({ ok: false, error: "generic" } as const);
    // each check works once, refused or not: the next press works out a new one
    proof.current = null;
    setSending(false);
    if (result.ok) setRef(result.ref);
    else setError(result.error);
  }

  if (ref) return <Sent reference={ref} form={form} />;

  const set = (name: keyof EnquiryValues, value: string | boolean) =>
    setValues((v) => ({ ...v, [name]: value }));
  const about = (name: EnquiryField, hint = false) => ({
    id: `ev-enquiry-${name}`,
    label: t(name),
    hint: hint ? t("messageHint") : undefined,
    error: wrong.includes(name) ? t(`fields.${name}`) : undefined,
  });
  const text = (name: EnquiryField, rest: React.ComponentProps<typeof Input>) => (
    <Field {...about(name)}>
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
      {form.demo ? <Alert live={false}>{t("demo")}</Alert> : null}
      {form.intro ? <p className="break-words whitespace-pre-line">{form.intro}</p> : null}
      <p className="text-muted-foreground text-sm">{t("notABooking")}</p>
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
          <legend className="mb-3 text-lg font-bold">{t("eventTitle")}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field {...about("eventType")}>
              <Select
                name="eventType"
                required
                value={values.eventType}
                onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                  set("eventType", e.target.value)
                }
              >
                <option value="">{t("chooseType")}</option>
                {EVENT_TYPES.map((k) => (
                  <option key={k} value={k}>
                    {te(k)}
                  </option>
                ))}
              </Select>
            </Field>
            {text("guests", { inputMode: "numeric", maxLength: 5, required: true })}
            <div className="flex flex-col gap-1">
              {text("wantedOn", {
                type: "date",
                min: today,
                max: addDays(today, DAYS_AHEAD),
                required: true,
              })}
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                <input
                  data-controlled={values.flexible}
                  type="checkbox"
                  name="flexible"
                  checked={values.flexible}
                  onChange={(e) => set("flexible", e.target.checked)}
                  className="size-5 shrink-0"
                />
                {t("flexible")}
              </label>
            </div>
            {text("startTime", { type: "time" })}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-3 text-lg font-bold">{t("youTitle")}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {text("name", { autoComplete: "name", maxLength: 80, required: true })}
            {text("company", { autoComplete: "organization", maxLength: 120 })}
            {text("email", {
              type: "email",
              autoComplete: "email",
              maxLength: 200,
              required: true,
            })}
            {text("phone", { type: "tel", autoComplete: "tel", maxLength: 30, required: true })}
          </div>
          <Field {...about("message", true)}>
            <Textarea
              name="message"
              rows={5}
              maxLength={1500}
              value={values.message}
              onChange={(e) => set("message", e.target.value)}
            />
          </Field>
        </fieldset>
        <p className="text-sm">
          <a
            href={form.privacy_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-text underline underline-offset-4"
          >
            {t("privacy", { business: form.business })}
            <span className="sr-only"> ({t("newTab")})</span>
          </a>
        </p>
        {/* beside the button, so that it is in view on a phone */}
        {error ? <Alert tone="danger">{t(`errors.${error}`, { phone: form.phone })}</Alert> : null}
        <Button type="submit" size="lg" className="self-start" aria-disabled={sending || undefined}>
          {sending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {sending ? t("sending") : t("send")}
        </Button>
      </form>
    </div>
  );
}

/** After sending: the reference and the phone number, and nothing else. */
export function Sent({ reference, form }: { reference: string; form: PublicForm }) {
  const t = useTranslations("eventEnquiry.sent");
  const te = useTranslations("eventEnquiry");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="flex flex-col gap-4">
      <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
        {t("title")}
      </h2>
      {form.demo ? (
        <Alert live={false}>{te("demo")}</Alert>
      ) : (
        <p>{t("body", { venue: form.venue })}</p>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{t("reference")}</dt>
        <dd className="font-semibold">{reference}</dd>
        <dt className="text-muted-foreground">{t("phone")}</dt>
        <dd>
          <a
            href={`tel:${form.phone.replace(/[^0-9+]/g, "")}`}
            className="text-accent-text font-semibold underline underline-offset-4"
          >
            {form.phone}
          </a>
        </dd>
      </dl>
      <p className="text-muted-foreground text-sm">{t("keep")}</p>
    </div>
  );
}
