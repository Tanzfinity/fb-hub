"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { STUCK_EVENT, type Stuck } from "@/lib/stuck";

/** The way on when trying again is no use: load the page again after a release or when somebody else signed in, or sign in again. What was typed stays until then. */
export function StuckBar() {
  const [stuck, setStuck] = useState<Stuck | null>(null);
  useEffect(() => {
    const show = (e: Event) => setStuck((e as CustomEvent<Stuck>).detail);
    window.addEventListener(STUCK_EVENT, show);
    return () => window.removeEventListener(STUCK_EVENT, show);
  }, []);
  return stuck ? <StuckMessage stuck={stuck} onClose={() => setStuck(null)} /> : null;
}

export function StuckMessage({ stuck, onClose }: { stuck: Stuck; onClose: () => void }) {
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
