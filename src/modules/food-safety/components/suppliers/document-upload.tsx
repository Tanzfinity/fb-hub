"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { uploadSupplierDocument } from "@/modules/food-safety/suppliers/actions";
import {
  SUPPLIER_DOCS_BUCKET,
  SUPPLIER_DOC_EXTENSIONS,
  SUPPLIER_DOC_MAX_BYTES,
  SUPPLIER_DOC_TYPES,
} from "@/modules/food-safety/suppliers/constants";

/**
 * Adds a certificate, insurance or specification. The file goes straight to the private
 * bucket under {org}/{supplier}/ (the storage policy allows only Food safety managers, and
 * only that folder), then the server records it. If recording fails the file is removed.
 */
export function SupplierDocumentUpload({
  orgSlug,
  orgId,
  supplierId,
}: {
  orgSlug: string;
  orgId: string;
  supplierId: string;
}) {
  const t = useTranslations("foodSafety.suppliers.documents");
  const keep = useKeep();
  const notice = useNotice();
  const form = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function submit(fd: FormData) {
    setError(null);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) return setError(t("errors.noFile"));
    const ext = SUPPLIER_DOC_EXTENSIONS[file.type];
    if (!ext) return setError(t("errors.fileType"));
    if (file.size > SUPPLIER_DOC_MAX_BYTES) return setError(t("errors.fileSize"));
    if (!navigator.onLine) return setError(t("errors.offline"));
    const path = `${orgId}/${supplierId}/${crypto.randomUUID()}.${ext}`;
    const storage = createClient().storage.from(SUPPLIER_DOCS_BUCKET);
    const { error: uploadError } = await storage.upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) return setError(t("errors.upload"));
    fd.delete("file");
    fd.set("path", path);
    const result = await keep(() => uploadSupplierDocument({}, fd));
    if (result.status !== "success") {
      // No answer: it may have been saved, and then the record needs its file.
      if (!result.retry) await storage.remove([path]);
      return setError(result.message ?? t("errors.upload"));
    }
    form.current?.reset();
    if (notice && result.message) notice(result.message);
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
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="supplierId" value={supplierId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="doc-type" label={t("fields.type")}>
          <Select name="docType" defaultValue="certificate" required>
            {SUPPLIER_DOC_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="doc-title" label={t("fields.title")} hint={t("fields.titleHint")}>
          <Input name="title" required minLength={2} maxLength={120} />
        </Field>
        <Field id="doc-expires" label={t("fields.expires")} optionalLabel={t("optional")}>
          <Input name="expiresOn" type="date" />
        </Field>
        <Field id="doc-file" label={t("fields.file")} hint={t("fields.fileHint")}>
          <Input
            name="file"
            type="file"
            required
            accept={Object.keys(SUPPLIER_DOC_EXTENSIONS).join(",")}
          />
        </Field>
      </div>
      <Button type="submit" className="self-start" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? t("uploading") : t("add")}
      </Button>
    </form>
  );
}
