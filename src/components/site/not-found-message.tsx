"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { notFoundAnswer } from "@/core/access-help";
import { NoAccess, useAccessHelp } from "./access-help";

/**
 * "Page not found" inside the workspace. Somebody who can switch modules on is told when the address belongs to one that is
 * off: by the address alone, so the same for every record in it. In the browser, because the page is kept from one address to
 * the next.
 */
export function NotFoundMessage() {
  const t = useTranslations("errors");
  const answer = notFoundAnswer(useAccessHelp()?.help ?? null, usePathname() ?? "");
  if (answer) return <NoAccess title={t("offTitle")} answer={answer} />;
  return (
    <>
      <h1 className="text-3xl font-extrabold">{t("notFoundTitle")}</h1>
      <p className="text-muted-foreground max-w-md">{t("notFoundBody")}</p>
      <Button asChild>
        <Link href="/app">{t("goHome")}</Link>
      </Button>
    </>
  );
}
