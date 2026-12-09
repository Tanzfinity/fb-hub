"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  HEADER_BACKGROUNDS,
  headerBackgroundCookie,
  headerBackgroundSrc,
  type HeaderBackground,
} from "@/components/brand/header-backgrounds";
import { cn } from "@/lib/utils";

/** Frosted button on the dark header (phone hero and desktop band). */
const GLASS =
  "border-sidebar-foreground/35 bg-sidebar-foreground/10 text-sidebar-foreground hover:bg-sidebar-foreground/20 border backdrop-blur-md [--ring:var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * "Change background" for the Overview header: a dialog with the nine drawn designs as
 * radio choices (words from the server, as `app` messages are not sent to the client). Saving writes the device cookie and refreshes, so the server draws the new
 * background on the next render. `compact` is the phone hero's round icon button.
 */
export type BackgroundPickerLabels = {
  change: string;
  title: string;
  hint: string;
  save: string;
  cancel: string;
  names: Record<HeaderBackground, string>;
};

export function BackgroundPicker({
  current,
  labels,
  compact = false,
}: {
  current: HeaderBackground;
  labels: BackgroundPickerLabels;
  compact?: boolean;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<HeaderBackground>(current);

  function open() {
    setChoice(current);
    ref.current?.showModal();
  }

  function save() {
    document.cookie = headerBackgroundCookie(choice);
    // Show the new picture at once; the refresh then brings the server's render in line.
    document.querySelectorAll<HTMLElement>("[data-header-background]").forEach((el) => {
      const shape = el.dataset.headerBackground === "wide" ? "wide" : "phone";
      el.style.backgroundImage = `url(${headerBackgroundSrc(choice, shape)})`;
    });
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
            "flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold",
          )}
        >
          <ImageIcon aria-hidden className="size-[18px]" />
          {labels.change}
        </button>
      )}
      <dialog
        ref={ref}
        aria-labelledby="header-background-title"
        className="bg-surface text-foreground m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-0 shadow-xl backdrop:bg-black/45"
      >
        <form
          method="dialog"
          className="flex flex-col gap-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div>
            <h2 id="header-background-title" className="text-lg font-semibold">
              {labels.title}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">{labels.hint}</p>
          </div>
          <fieldset className="grid grid-cols-3 gap-x-2.5 gap-y-3">
            <legend className="sr-only">{labels.title}</legend>
            {HEADER_BACKGROUNDS.map((id) => (
              <label key={id} className="group flex min-w-0 cursor-pointer flex-col gap-1.5">
                <input
                  type="radio"
                  name="header-background"
                  value={id}
                  checked={choice === id}
                  onChange={() => setChoice(id)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className="peer-focus-visible:outline-accent peer-checked:outline-accent block h-16 rounded-xl bg-cover bg-center shadow-sm outline-offset-2 peer-checked:outline-3 peer-focus-visible:outline-2"
                  style={{ backgroundImage: `url(${headerBackgroundSrc(id, "phone")})` }}
                />
                <span className="truncate text-xs font-semibold">{labels.names[id]}</span>
              </label>
            ))}
          </fieldset>
          <div className="flex justify-end gap-2.5">
            <Button type="button" variant="outline" onClick={() => ref.current?.close()}>
              {labels.cancel}
            </Button>
            <Button type="submit" variant="ink">
              {labels.save}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
