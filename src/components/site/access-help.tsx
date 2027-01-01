"use client";

import { createContext, useContext } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import type { AccessAnswer, AccessHelp } from "@/core/access-help";

type Known = { help: AccessHelp; moduleNames: Record<string, string> };
const AccessContext = createContext<Known | null>(null);

/**
 * What this person may change themselves, for the pages that say "no": the error page and "Page not found" get nothing from
 * the server. The workspace layout fills it; without it (outside a business) the words are the general ones.
 */
export function AccessHelpProvider({ children, ...known }: Known & { children: React.ReactNode }) {
  return <AccessContext.Provider value={known}>{children}</AccessContext.Provider>;
}

export const useAccessHelp = () => useContext(AccessContext);

/** A page that did not open: why, where to change it for whoever can, and the way home. */
export function NoAccess({ title, answer }: { title: string; answer: AccessAnswer }) {
  const t = useTranslations("errors");
  const names = useAccessHelp()?.moduleNames;
  const { say, module, link } = answer;
  return (
    <>
      <h1 className="text-3xl font-extrabold">{title}</h1>
      <p className="text-muted-foreground max-w-md">
        {t(`access.${say}`, { module: (module && names?.[module]) ?? "" })}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        {link ? (
          <Button asChild>
            <Link href={link.href}>{t(`access.${link.words}`)}</Link>
          </Button>
        ) : null}
        <Button asChild variant={link ? "secondary" : "primary"}>
          <Link href="/app">{t("forbiddenHome")}</Link>
        </Button>
      </div>
    </>
  );
}
