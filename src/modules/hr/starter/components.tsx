"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { useKeep } from "@/components/forms/use-keep";
import { useNotice } from "@/components/forms/notices";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import {
  CHECK_METHODS,
  STAFF_DOC_EXTENSIONS,
  STAFF_DOC_MAX_BYTES,
  STAFF_DOCS_BUCKET,
} from "../documents/constants";
import { checkPaper, openPaper, paperSent, startPaper } from "./actions";

/** The new starter sends one paper. It goes straight to the private store; only HR can open it. */
export function SendPaper({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations("hr.starter.send");
  const keep = useKeep();
  const notice = useNotice();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function send(fd: FormData) {
    setError(null);
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return setError(t("none"));
    if (!STAFF_DOC_EXTENSIONS[file.type]) return setError(t("type"));
    if (file.size > STAFF_DOC_MAX_BYTES) return setError(t("size"));
    const place = await keep(() => startPaper(orgSlug, file.type), { repeatable: true });
    const at = place.data as { id: string; path: string } | undefined;
    if (place.status !== "success" || !at) return setError(place.message ?? t("notSent"));
    const { error: failed } = await createClient()
      .storage.from(STAFF_DOCS_BUCKET)
      .upload(at.path, file, { contentType: file.type, upsert: false });
    if (failed) return setError(t("notSent"));
    const done = await keep(() => paperSent(orgSlug, at.id));
    if (done.status !== "success") return setError(done.message ?? t("notSent"));
    form.current?.reset();
    if (done.message) notice?.(done.message);
    router.refresh();
  }
  return (
    <form
      ref={form}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(() => send(fd));
      }}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field id="starter-file" label={t("file")} hint={t("hint")}>
        <Input
          name="file"
          type="file"
          required
          accept={Object.keys(STAFF_DOC_EXTENSIONS).join(",")}
          className="py-2.5"
        />
      </Field>
      <Button type="submit" className="self-start max-md:w-full" disabled={pending}>
        {pending ? t("sending") : t("send")}
      </Button>
    </form>
  );
}

/** HR: open one paper, then record the check or ask for it again. */
export function PaperCheck({
  orgSlug,
  id,
  label,
  today,
  mine,
}: {
  orgSlug: string;
  id: string;
  label: string;
  today: string;
  /** Your own papers: somebody else checks them. */
  mine: boolean;
}) {
  const t = useTranslations("hr.starter.box");
  const keep = useKeep();
  const tc = useTranslations("hr.documents.check");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ids = (
    <>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="paperId" value={id} />
    </>
  );
  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await keep(() => openPaper(orgSlug, id), { repeatable: true });
            if (r.status === "success" && r.value) window.location.assign(r.value);
            else setError(r.message ?? t("notOpened"));
          })
        }
      >
        <span>
          {t("open")}
          <span className="sr-only">, {label}</span>
        </span>
      </Button>
      {mine ? (
        <p className="text-muted-foreground text-sm">{t("mine")}</p>
      ) : (
        <>
          <p className="text-sm">{t("pictureAlone")}</p>
          <ActionForm action={checkPaper}>
            {ids}
            <div className="grid gap-4 md:grid-cols-2">
              <Field id={`paper-title-${id}`} label={t("name")} hint={t("nameHint")}>
                <Input name="title" required minLength={2} maxLength={120} autoComplete="off" />
              </Field>
              <Field id={`paper-method-${id}`} label={tc("method")} hint={tc("methodHint")}>
                <Select name="method" required defaultValue="">
                  <option value="">{tc("choose")}</option>
                  {CHECK_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {tc(`methods.${m}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id={`paper-on-${id}`} label={tc("on")}>
                <Input name="on" type="date" required max={today} defaultValue={today} />
              </Field>
              <Field id={`paper-until-${id}`} label={t("until")} hint={t("untilHint")}>
                <Input name="until" type="date" min={today} />
              </Field>
            </div>
            <SubmitButton className="self-start">{t("record")}</SubmitButton>
          </ActionForm>
          <ActionForm action={checkPaper}>
            {ids}
            <input type="hidden" name="again" value="yes" />
            <SubmitButton variant="secondary" className="self-start">
              {t("again")}
            </SubmitButton>
          </ActionForm>
        </>
      )}
    </div>
  );
}
