"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Label } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { setIngredientSpec } from "../actions";
import { SPEC_MAX_BYTES, SPEC_MIME_TYPES } from "../constants";

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Uploads a supplier specification sheet to the private allergen-specs bucket
 * (path org/ingredient/uuid.ext, enforced by the storage policy), then records
 * the path on the ingredient through a server action.
 */
export function SpecUpload({
  orgSlug,
  orgId,
  ingredientId,
}: {
  orgSlug: string;
  orgId: string;
  ingredientId: string;
}) {
  const t = useTranslations("allergens.ingredient");
  const keep = useKeep();
  const notice = useNotice();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function onFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!SPEC_MIME_TYPES.includes(file.type)) return setError(t("specType"));
    if (file.size > SPEC_MAX_BYTES) return setError(t("specSize"));
    start(async () => {
      const path = `${orgId}/${ingredientId}/${crypto.randomUUID()}.${EXT[file.type]}`;
      const bucket = createClient().storage.from("allergen-specs");
      const { error: uploadError } = await bucket.upload(path, file, {
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) return setError(t("specFailed"));
      const fd = new FormData();
      fd.set("orgSlug", orgSlug);
      fd.set("ingredientId", ingredientId);
      fd.set("specPath", path);
      const result = await keep(() => setIngredientSpec({}, fd));
      if (result.status === "error") {
        // Not recorded, so nothing refers to the new file. Best effort.
        // No answer: it may have been saved, and then the record needs its file.
        if (!result.retry) await bucket.remove([path]).catch(() => {});
        return setError(result.message ?? t("specFailed"));
      }
      if (result.message) notice?.(result.message);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Label
        htmlFor="spec-file"
        className="border-input bg-surface hover:bg-surface-muted has-focus-visible:outline-ring inline-flex h-11 cursor-pointer items-center gap-2 self-start rounded-md border px-5 font-semibold has-focus-visible:outline-2"
      >
        {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
        {pending ? t("specUploading") : t("specUpload")}
        <input
          id="spec-file"
          type="file"
          accept={SPEC_MIME_TYPES.join(",")}
          className="sr-only"
          disabled={pending}
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </Label>
      <p className="text-muted-foreground text-sm">{t("specHint")}</p>
    </div>
  );
}
