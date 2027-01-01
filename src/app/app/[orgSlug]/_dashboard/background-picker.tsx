"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useKeep } from "@/components/forms/use-keep";
import {
  HEADER_BACKGROUNDS,
  HEADER_PHOTO_BUCKET,
  clearHeaderBackgroundCookie,
  headerBackgroundImage,
  headerBackgroundSrc,
  newHeaderPhotoPath,
  type HeaderBackground,
} from "@/components/brand/header-backgrounds";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/images";
import { cn } from "@/lib/utils";
import { saveHeaderBackground } from "./background-actions";

/** Frosted button on the dark header (phone hero and desktop band). */
const GLASS =
  "border-sidebar-foreground/35 bg-sidebar-foreground/10 text-sidebar-foreground hover:bg-sidebar-foreground/20 border backdrop-blur-md [--ring:var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2";

const THUMB =
  "peer-focus-visible:outline-accent peer-checked:outline-accent block h-16 rounded-xl bg-cover bg-center shadow-sm outline-offset-2 peer-checked:outline-3 peer-focus-visible:outline-2";

export type BackgroundPickerLabels = {
  change: string;
  title: string;
  hint: string;
  save: string;
  saving: string;
  cancel: string;
  photo: string;
  upload: string;
  replace: string;
  uploading: string;
  photoHint: string;
  photoDemo: string;
  photoFailed: string;
  saveFailed: string;
  names: Record<HeaderBackground, string>;
};

/**
 * "Change background" for the Overview header: the nine drawn designs and the person's own
 * photo as radio choices (words from the server, as `app` messages are not sent to the
 * client). A photo is made smaller on the device and uploaded straight to the person's own
 * folder of the private bucket; Save stores the choice on their account through
 * `saveHeaderBackground` (which removes the photo it replaces), forgets the part 1 device
 * cookie, swaps the picture at once and refreshes. A photo uploaded but not saved is removed
 * again when the dialog closes. `compact` is the phone hero's round icon button; otherwise a small,
 * quiet pill that sits above the desktop hero (owner, 21/12/2026).
 */
export function BackgroundPicker({
  current,
  photoUrl,
  orgSlug,
  orgId,
  userId,
  canUpload,
  labels,
  compact = false,
}: {
  current: HeaderBackground | "photo";
  photoUrl: string | null;
  orgSlug: string;
  orgId: string;
  userId: string;
  canUpload: boolean;
  labels: BackgroundPickerLabels;
  compact?: boolean;
}) {
  const router = useRouter();
  const keep = useKeep();
  const ref = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<HeaderBackground | "photo">(current);
  const [uploaded, setUploaded] = useState<{ path: string; preview: string } | null>(null);
  /** The upload not yet saved: a ref, as the dialog's close event runs before a re-render. */
  const pending = useRef<string | null>(null);
  const [state, setState] = useState<"idle" | "uploading" | "saving">("idle");
  const [error, setError] = useState<string | null>(null);
  const preview = uploaded?.preview ?? photoUrl;
  const titleId = compact ? "header-background-title-phone" : "header-background-title";

  function open() {
    setChoice(current);
    setError(null);
    ref.current?.showModal();
  }

  /** Removes a photo that was uploaded in this dialog but not saved. */
  async function discardUpload() {
    const path = pending.current;
    pending.current = null;
    setUploaded((u) => {
      if (u && u.path === path) URL.revokeObjectURL(u.preview);
      return u && u.path === path ? null : u;
    });
    if (path) await createClient().storage.from(HEADER_PHOTO_BUCKET).remove([path]);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setState("uploading");
    try {
      const blob = await compressImage(file);
      const path = newHeaderPhotoPath(orgId, userId);
      const { error: uploadError } = await createClient()
        .storage.from(HEADER_PHOTO_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      if (uploadError) throw uploadError;
      await discardUpload();
      pending.current = path;
      setUploaded({ path, preview: URL.createObjectURL(blob) });
      setChoice("photo");
    } catch {
      setError(labels.photoFailed);
    } finally {
      setState("idle");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save() {
    // Nothing new to store: the saved photo is still chosen.
    if (choice === "photo" && !uploaded) {
      ref.current?.close();
      return;
    }
    setError(null);
    setState("saving");
    const result = await keep(
      () =>
        saveHeaderBackground({
          orgSlug,
          background: choice,
          photoPath: choice === "photo" ? uploaded?.path : undefined,
        }),
      { repeatable: true },
    );
    setState("idle");
    if (result.status !== "ok") {
      setError(result.message || labels.saveFailed);
      return;
    }
    document.cookie = clearHeaderBackgroundCookie();
    // Show the new picture at once; the refresh then brings the server's render in line.
    document.querySelectorAll<HTMLElement>("[data-header-background]").forEach((el) => {
      const shape = el.dataset.headerBackground === "wide" ? "wide" : "phone";
      el.style.backgroundImage = headerBackgroundImage(choice, preview, shape);
    });
    // The saved photo stays; an upload that was not chosen is removed on close.
    if (choice === "photo") pending.current = null;
    setUploaded(null);
    ref.current?.close();
    router.refresh();
  }

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={open}
          aria-label={labels.change}
          aria-haspopup="dialog"
          className={cn(GLASS, "flex size-11 shrink-0 items-center justify-center rounded-full")}
        >
          <ImageIcon aria-hidden className="size-5" />
        </button>
      ) : (
        <button
          type="button"
          onClick={open}
          aria-haspopup="dialog"
          className={cn(
            GLASS,
            "text-muted-foreground hover:text-foreground flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold",
          )}
        >
          <ImageIcon aria-hidden className="size-4" />
          {labels.change}
        </button>
      )}
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={() => void discardUpload()}
        className="bg-surface text-foreground m-auto max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-0 shadow-xl backdrop:bg-black/45"
      >
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div>
            <h2 id={titleId} className="text-lg font-semibold">
              {labels.title}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">{labels.hint}</p>
          </div>
          <fieldset className="grid grid-cols-3 gap-x-2.5 gap-y-3">
            <legend className="sr-only">{labels.title}</legend>
            {HEADER_BACKGROUNDS.map((id) => (
              <label key={id} className="flex min-w-0 cursor-pointer flex-col gap-1.5">
                <input
                  data-controlled={choice === id}
                  type="radio"
                  name="header-background"
                  value={id}
                  checked={choice === id}
                  onChange={() => setChoice(id)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className={THUMB}
                  style={{ backgroundImage: `url(${headerBackgroundSrc(id, "phone")})` }}
                />
                <span className="truncate text-xs font-semibold">{labels.names[id]}</span>
              </label>
            ))}
            {preview ? (
              <label className="flex min-w-0 cursor-pointer flex-col gap-1.5">
                <input
                  data-controlled={choice === "photo"}
                  type="radio"
                  name="header-background"
                  value="photo"
                  checked={choice === "photo"}
                  onChange={() => setChoice("photo")}
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className={THUMB}
                  style={{ backgroundImage: headerBackgroundImage("photo", preview, "phone") }}
                />
                <span className="truncate text-xs font-semibold">{labels.photo}</span>
              </label>
            ) : null}
          </fieldset>
          <div className="border-border flex flex-col gap-2 border-t pt-4">
            {canUpload ? (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label={labels.upload}
                  className="sr-only"
                  tabIndex={-1}
                  onChange={(e) => void onFile(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  disabled={state !== "idle"}
                  onClick={() => fileRef.current?.click()}
                >
                  {state === "uploading" ? (
                    <Loader2 aria-hidden className="size-4 animate-spin" />
                  ) : (
                    <Upload aria-hidden className="size-4" />
                  )}
                  {state === "uploading"
                    ? labels.uploading
                    : preview
                      ? labels.replace
                      : labels.upload}
                </Button>
                <p className="text-muted-foreground text-xs">{labels.photoHint}</p>
              </>
            ) : (
              <p className="text-muted-foreground text-xs">{labels.photoDemo}</p>
            )}
          </div>
          {error ? (
            <p role="alert" className="text-danger text-sm font-medium">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => ref.current?.close()}>
              {labels.cancel}
            </Button>
            <Button type="submit" variant="ink" disabled={state !== "idle"}>
              {state === "saving" ? labels.saving : labels.save}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
