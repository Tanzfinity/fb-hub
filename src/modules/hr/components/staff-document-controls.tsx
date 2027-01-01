"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Download, Loader2, Trash2, Upload } from "lucide-react";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import {
  addStaffDocument,
  openStaffDocument,
  removeStaffDocument,
} from "@/modules/hr/documents/actions";
import {
  CHECK_METHODS,
  STAFF_DOCS_BUCKET,
  STAFF_DOC_EXTENSIONS,
  STAFF_DOC_KINDS,
  STAFF_DOC_MAX_BYTES,
} from "@/modules/hr/documents/constants";

/**
 * Adds a document. The file goes straight to the private bucket under {org}/{membership}/
 * (the storage policy allows only HR managers with two-step sign-in), then the server records
 * it. If recording fails the file is removed again.
 */
export function StaffDocumentUpload({
  orgSlug,
  orgId,
  membershipId,
  checkers,
  me,
  today,
}: {
  orgSlug: string;
  orgId: string;
  membershipId: string;
  /** Colleagues who may have made the right-to-work check. */
  checkers: { id: string; name: string }[];
  /** The reader's own membership: the usual checker. */
  me: string;
  today: string;
}) {
  const t = useTranslations("hr.documents");
  const keep = useKeep();
  const notice = useNotice();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<string>("right_to_work");
  const [pending, startTransition] = useTransition();

  async function submit(fd: FormData) {
    setError(null);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) return setError(t("errors.noFile"));
    const ext = STAFF_DOC_EXTENSIONS[file.type];
    if (!ext) return setError(t("errors.fileType"));
    if (file.size > STAFF_DOC_MAX_BYTES) return setError(t("errors.fileSize"));
    if (!navigator.onLine) return setError(t("errors.offline"));
    const path = `${orgId}/${membershipId}/${crypto.randomUUID()}.${ext}`;
    const storage = createClient().storage.from(STAFF_DOCS_BUCKET);
    const { error: uploadError } = await storage.upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) return setError(t("errors.upload"));
    fd.delete("file");
    fd.set("path", path);
    const result = await keep(() => addStaffDocument({}, fd));
    if (result.status !== "success") {
      // No answer: it may have been saved, and then the record needs its file.
      if (!result.retry) await storage.remove([path]);
      return setError(result.message ?? t("errors.upload"));
    }
    form.current?.reset();
    if (notice && result.message) notice(result.message);
    router.refresh();
  }

  return (
    <form
      ref={form}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => submit(fd));
      }}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Alert tone="warning">{t("notHealth")}</Alert>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="membershipId" value={membershipId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="staff-doc-kind" label={t("fields.kind")}>
          <Select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} required>
            {STAFF_DOC_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kinds.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="staff-doc-title" label={t("fields.title")} hint={t("fields.titleHint")}>
          <Input name="title" required minLength={2} maxLength={120} />
        </Field>
        <Field
          id="staff-doc-check"
          label={t("fields.checkAgain")}
          hint={t("fields.checkAgainHint")}
          optionalLabel={t("fields.optional")}
        >
          <Input name="checkAgainOn" type="date" />
        </Field>
        <Field id="staff-doc-file" label={t("fields.file")} hint={t("fields.fileHint")}>
          <Input
            name="file"
            type="file"
            required
            accept={Object.keys(STAFF_DOC_EXTENSIONS).join(",")}
          />
        </Field>
      </div>
      {kind === "right_to_work" ? (
        <fieldset className="flex flex-col gap-4">
          <legend className="float-left mb-1 w-full font-semibold">{t("check.groupTitle")}</legend>
          <p className="text-muted-foreground text-sm">{t("check.groupHint")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="staff-doc-checked-on" label={t("check.on")}>
              <Input name="checkedOn" type="date" required max={today} />
            </Field>
            <Field id="staff-doc-checked-by" label={t("check.by")}>
              <Select name="checkedBy" required defaultValue={me}>
                {checkers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="sm:col-span-full">
              <Field id="staff-doc-method" label={t("check.method")} hint={t("check.methodHint")}>
                <Select name="checkMethod" required defaultValue="">
                  <option value="">{t("check.choose")}</option>
                  {CHECK_METHODS.map((c) => (
                    <option key={c} value={c}>
                      {t(`check.methods.${c}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
        </fieldset>
      ) : null}
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
        {pending ? t("uploading") : t("add")}
      </Button>
    </form>
  );
}

/** Download (a one-minute link, logged) and, for HR managers, remove. */
export function StaffDocumentActions({
  orgSlug,
  documentId,
  title,
  canRemove,
}: {
  orgSlug: string;
  documentId: string;
  title: string;
  canRemove: boolean;
}) {
  const t = useTranslations("hr.documents");
  const keep = useKeep();
  const notice = useNotice();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function fields() {
    const fd = new FormData();
    fd.set("orgSlug", orgSlug);
    fd.set("documentId", documentId);
    return fd;
  }

  function open() {
    setError(null);
    startTransition(async () => {
      const result = await keep(() => openStaffDocument({}, fields()), { repeatable: true });
      if (result.status !== "success" || !result.value) {
        setError(result.message || t("errors.open"));
        return;
      }
      window.location.assign(result.value);
    });
  }

  function remove() {
    if (!window.confirm(t("removeConfirm"))) return;
    setError(null);
    startTransition(async () => {
      const result = await keep(() => removeStaffDocument({}, fields()));
      if (result.status !== "success") {
        setError(result.message ?? t("errors.open"));
        return;
      }
      if (notice && result.message) notice(result.message);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="secondary"
        size="md"
        onClick={open}
        disabled={pending}
        aria-label={`${t("open")}: ${title}`}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
        {t("open")}
      </Button>
      {canRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={remove}
          disabled={pending}
          aria-label={`${t("remove")}: ${title}`}
        >
          <Trash2 aria-hidden />
          {t("remove")}
        </Button>
      ) : null}
      {error ? (
        <span className="text-danger text-sm" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
