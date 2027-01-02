"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { STUCK_EVENT, type Stuck } from "@/lib/stuck";

/** The way on when trying again is no use: load the page again after a release, or sign in again. What was typed stays until then. */
export function StuckBar() {
  const [stuck, setStuck] = useState<Stuck | null>(null);
  useEffect(() => {
    const show = (e: Event) => setStuck((e as CustomEvent<Stuck | null>).detail);
    window.addEventListener(STUCK_EVENT, show);
    return () => window.removeEventListener(STUCK_EVENT, show);
  }, []);
  if (stuck === "otherPerson") return <OtherPersonLock />;
  return stuck ? <StuckMessage stuck={stuck} onClose={() => setStuck(null)} /> : null;
}

/**
 * Covers the page while somebody else is signed in. It can't be closed: an answer given here would wait under the name of the person
 * who opened the page. It goes by itself when that person is back (lib/device-person.ts), with what they typed still there.
 */
export function OtherPersonLock() {
  const t = useTranslations("actions");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // A browser lets the back gesture close it the second time: open it again.
    const again = () => dialog?.showModal();
    dialog?.addEventListener("close", again);
    return () => {
      dialog?.removeEventListener("close", again);
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="other-person"
      onCancel={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.preventDefault();
      }}
      className="bg-surface text-foreground backdrop:bg-background m-auto w-[calc(100%-2rem)] max-w-md rounded-xl p-6 shadow-lg print:hidden"
    >
      <p id="other-person">{t("otherPerson")}</p>
      <Button type="button" className="mt-4 w-full" onClick={() => window.location.reload()}>
        {t("reload")}
      </Button>
    </dialog>
  );
}

export function StuckMessage({
  stuck,
  onClose,
}: {
  stuck: Exclude<Stuck, "otherPerson">;
  onClose: () => void;
}) {
  const t = useTranslations("actions");
  const tc = useTranslations("common");
  return (
    <div className="fixed inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md shadow-lg md:bottom-6 print:hidden">
      <Alert tone="warning" className="bg-surface pr-12">
        <p>{t(stuck)}</p>
        {stuck !== "signedOut" ? (
          <Button
            type="button"
            variant="link"
            className="min-h-11 px-0"
            onClick={() => window.location.reload()}
          >
            {t("reload")}
          </Button>
        ) : (
          <Button asChild variant="link" className="min-h-11 px-0">
            <a href="/sign-in" target="_blank" rel="noopener">
              {t("signIn")}
            </a>
          </Button>
        )}
      </Alert>
      <button
        type="button"
        onClick={onClose}
        aria-label={tc("dismiss")}
        className="text-muted-foreground hover:text-foreground absolute top-2 right-2 flex size-8 items-center justify-center rounded-full"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
