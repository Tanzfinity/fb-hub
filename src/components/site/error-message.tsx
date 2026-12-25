"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import Link from "@/components/ui/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FORBIDDEN_DIGEST } from "@/core/permissions";

export type PageError = { error: Error & { digest?: string }; reset: () => void };

/**
 * What "Try again" does. A tab opened before a release posts to a server action the new release
 * no longer has; showing the same page again would fail the same way, so the page is loaded afresh.
 */
export const retryFor = (error: Error, reset: () => void, reload: () => void) =>
  unstable_isUnrecognizedActionError(error) ? reload : reset;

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
        <Button onClick={retryFor(error, reset, () => window.location.reload())}>
          {t("retry")}
        </Button>
      )}
    </>
  );
}
