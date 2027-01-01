"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images";

export const FOOD_SAFETY_PHOTO_BUCKET = "food-safety-photos";

/**
 * Optional photo evidence. Uploads straight to the private bucket under
 * {org}/{user}/ (storage policies allow only that folder) and hands back the
 * path. Needs a connection: until the photo is uploaded it stays here, to upload again (by itself when
 * the connection is back) or to remove, and the browser holds back the form around it meanwhile, so
 * that no record goes without the photo unnoticed.
 * With `name`, the path is also sent with the surrounding form.
 */
export function PhotoField({
  orgId,
  userId,
  value,
  onChange,
  name,
  compact = false,
}: {
  orgId: string;
  userId: string;
  value?: string | null;
  onChange?: (path: string | null) => void;
  name?: string;
  compact?: boolean;
}) {
  const t = useTranslations("foodSafety.photo");
  const [own, setOwn] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "uploading" | "error" | "offline">("idle");
  const path = value === undefined ? own : value;
  const hidden = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** Chosen, but not uploaded. */
  const [waiting, setWaiting] = useState<File | null>(null);
  const hold = state === "uploading" ? t("stillUploading") : waiting ? t("waiting") : "";
  useEffect(() => picker.current?.setCustomValidity(hold), [hold, path]);

  // Inside a server-action form: clear the photo when the form resets after a save.
  useEffect(() => {
    const form = hidden.current?.form;
    if (!form) return;
    const clear = () => {
      setOwn(null);
      setPreview(null);
      setWaiting(null);
      setState("idle");
    };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);

  const set = (next: string | null) => {
    setOwn(next);
    onChange?.(next);
    if (!next) setPreview(null);
  };

  async function onFile(file: File | undefined) {
    if (!file || state === "uploading") return;
    setWaiting(file);
    if (!navigator.onLine) {
      setState("offline");
      return;
    }
    setState("uploading");
    try {
      const blob = await compressImage(file);
      const next = `${orgId}/${userId}/${crypto.randomUUID()}.jpg`;
      const { error } = await createClient()
        .storage.from(FOOD_SAFETY_PHOTO_BUCKET)
        .upload(next, blob, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      setPreview(URL.createObjectURL(blob));
      set(next);
      setWaiting(null);
      setState("idle");
    } catch {
      setState("error");
    }
  }

  const again = useEffectEvent(() => void onFile(waiting ?? undefined));
  useEffect(() => {
    if (!waiting) return;
    const online = () => again();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [waiting]);

  return (
    <div className="flex flex-col gap-2">
      {name ? <input ref={hidden} type="hidden" name={name} value={path ?? ""} /> : null}
      {path && preview ? (
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own photo */}
          <img
            src={preview}
            alt={t("preview")}
            className={
              compact
                ? "border-border size-16 rounded-md border object-cover"
                : "border-border size-24 rounded-md border object-cover"
            }
          />
          <Button type="button" variant="ghost" size="sm" onClick={() => set(null)}>
            <X aria-hidden />
            {t("remove")}
          </Button>
        </div>
      ) : (
        <label
          className={
            "border-input bg-surface hover:bg-surface-muted has-focus-visible:outline-ring relative flex cursor-pointer items-center justify-center gap-2 self-start rounded-md border-[1.5px] border-dashed text-sm font-semibold has-focus-visible:outline-2 " +
            (compact ? "min-h-11 px-3" : "min-h-12 px-4")
          }
        >
          {state === "uploading" ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <Camera className="size-5" aria-hidden />
          )}
          {state === "uploading" ? t("uploading") : t("add")}
          <input
            ref={picker}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            aria-disabled={state === "uploading" || undefined}
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      {state === "error" ? (
        <p className="text-danger text-sm" role="alert">
          {t("failed")}
        </p>
      ) : null}
      {state === "offline" ? (
        <p className="text-muted-foreground text-sm" role="status">
          {t("needsConnection")}
        </p>
      ) : null}
      {waiting && state !== "uploading" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void onFile(waiting)}>
            {t("tryAgain")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setWaiting(null);
              setState("idle");
            }}
          >
            <X aria-hidden />
            {t("remove")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
