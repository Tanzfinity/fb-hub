"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { keepLink } from "./actions";
import { DEMO_LINK_PATH, secretFrom } from "./link";

/**
 * Takes the secret out of the address (it is only in the browser, behind the "#"), hands it to the server and loads
 * the page again without it, so it stays in no history entry and in no picture of the screen.
 */
export function LinkReader({ children }: { children: React.ReactNode }) {
  const t = useTranslations("demo.link");
  const [reading, setReading] = useState(true);

  useEffect(() => {
    const read = async () => {
      const secret = secretFrom(window.location.hash);
      if (secret) {
        setReading(true);
        window.history.replaceState(null, "", DEMO_LINK_PATH);
        // No connection: the page then says that the link didn't open, and the person opens it again.
        await keepLink(secret).catch(() => undefined);
        window.location.reload();
        return;
      }
      setReading(false);
    };
    const start = window.setTimeout(() => void read(), 0);
    const again = () => void read();
    window.addEventListener("hashchange", again);
    return () => {
      window.clearTimeout(start);
      window.removeEventListener("hashchange", again);
    };
  }, []);

  if (!reading) return children;
  return (
    <>
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm">
        <Loader2 className="size-5 animate-spin" aria-hidden />
        {t("checking")}
      </p>
      <noscript>
        <p className="text-center text-sm">{t("needsScript")}</p>
      </noscript>
    </>
  );
}
