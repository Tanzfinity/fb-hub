"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import type { CopyLabel } from "../licence-copy-labels";
import { openLicenceCopy, setLicenceCopy } from "../licence-actions";
import { LICENCE_BUCKET, LICENCE_FILE_TYPES, checkLicenceFile } from "../licence-schemas";

/**
 * The scanned copy: opens it through a one-minute link, and (with regulatory.licences) uploads a
 * new one straight to the private bucket under <org>/<licence>/, then records it. A failed
 * record removes the file again.
 */
export function LicenceCopy({
  orgSlug,
  orgId,
  licenceId,
  hasCopy,
  canUpload,
  labels,
}: {
  orgSlug: string;
  orgId: string;
  licenceId: string;
  hasCopy: boolean;
  canUpload: boolean;
  labels: Record<CopyLabel, string>;
}) {
  const t = (key: CopyLabel) => labels[key];
  const notice = useNotice();
  const keep = useKeep();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function upload(fd: FormData) {
    setError(null);
    const file = fd.get("file");
    if (!(file instanceof File)) return setError(t("noFile"));
    const check = checkLicenceFile(file);
    if (!check.ok) return setError(check.reason === "type" ? t("fileType") : t("fileSize"));
    const path = `${orgId}/${licenceId}/${crypto.randomUUID()}.${check.ext}`;
    const storage = createClient().storage.from(LICENCE_BUCKET);
    const { error: uploadError } = await storage.upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) return setError(t("upload"));
    const record = new FormData();
    record.set("orgSlug", orgSlug);
    record.set("licenceId", licenceId);
    record.set("path", path);
    const result = await keep(() => setLicenceCopy({}, record));
    if (result.status !== "success") {
      // No answer: it may have been saved, and then the record needs its file.
      if (!result.retry) await storage.remove([path]);
      return setError(result.message ?? t("upload"));
    }
    form.current?.reset();
    if (notice && result.message) notice(result.message);
    router.refresh();
  }

  async function open() {
    setError(null);
    const fd = new FormData();
    fd.set("orgSlug", orgSlug);
    fd.set("licenceId", licenceId);
    const result = await keep(() => openLicenceCopy({}, fd), { repeatable: true });
    if (result.status !== "success" || !result.link)
      return setError(result.message ?? t("copyError"));
    window.open(result.link, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="flex flex-col gap-3">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {hasCopy ? (
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          disabled={pending}
          onClick={() => startTransition(open)}
        >
          {t("openCopy")}
        </Button>
      ) : (
        <p className="text-muted-foreground text-sm">{t("noCopy")}</p>
      )}
      {canUpload ? (
        <form
          ref={form}
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            startTransition(() => upload(fd));
          }}
        >
          <Field id={`reg-copy-${licenceId}`} label={t("copyField")} hint={t("copyHint")}>
            <Input
              name="file"
              type="file"
              required
              accept={Object.keys(LICENCE_FILE_TYPES).join(",")}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={pending}>
            {hasCopy ? t("replaceCopy") : t("uploadCopy")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
