"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";

type Next = { href: string; label: string };
type Notice = { id: number; message: string; next?: Next };
const NoticeContext = createContext<((message: string, next?: Next) => void) | null>(null);

/**
 * Workspace-wide confirmation messages. Success messages from forms appear
 * here so they stay visible when the form itself disappears (for example,
 * after an item is resolved). Announced politely to screen readers.
 */
export function NoticeProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common");
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setNotices((list) => list.filter((n) => n.id !== id));
  }, []);

  const show = useCallback(
    (message: string, next?: Next) => {
      const id = nextId.current++;
      setNotices((list) => [...list.slice(-2), { id, message, next }]);
      // Longer when there is a link to follow.
      window.setTimeout(() => dismiss(id), next ? 20000 : 8000);
    },
    [dismiss],
  );

  return (
    <NoticeContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 md:bottom-6"
      >
        {notices.map((n) => (
          <div key={n.id} className="pointer-events-auto relative w-full max-w-md shadow-lg">
            <Alert tone="success" className="bg-surface pr-12">
              {n.message}
              {n.next ? (
                <>
                  {" "}
                  <Link
                    href={n.next.href}
                    className="font-semibold underline underline-offset-4"
                    onClick={() => dismiss(n.id)}
                  >
                    {n.next.label}
                  </Link>
                </>
              ) : null}
            </Alert>
            <button
              type="button"
              onClick={() => dismiss(n.id)}
              aria-label={t("dismiss")}
              className="text-muted-foreground hover:text-foreground absolute top-2 right-2 flex size-8 items-center justify-center rounded-full"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </NoticeContext.Provider>
  );
}

/** Returns a function that shows a notice, or null outside a NoticeProvider. */
export function useNotice() {
  return useContext(NoticeContext);
}
