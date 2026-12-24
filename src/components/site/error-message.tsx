"use client";

import Link from "@/components/ui/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FORBIDDEN_DIGEST } from "@/core/permissions";

export type PageError = { error: Error & { digest?: string }; reset: () => void };

/** What an error page says. The page around it differs: with or without the workspace menus. */
export function ErrorMessage({ error, reset }: PageError) {
  const t = useTranslations("errors");
  // A refusal is not a fault: trying again would never help.
  const forbidden = error.digest === FORBIDDEN_DIGEST;
  return (
    <>
      <h1 className="text-3xl font-extrabold">{t(forbidden ? "forbiddenTitle" : "errorTitle")}</h1>
      <p className="text-muted-foreground max-w-md">
        {t(forbidden ? "forbiddenBody" : "errorBody")}
      </p>
      {forbidden ? (
        <Button asChild>
          <Link href="/app">{t("forbiddenHome")}</Link>
        </Button>
      ) : (
        <Button onClick={reset}>{t("retry")}</Button>
      )}
    </>
  );
}
