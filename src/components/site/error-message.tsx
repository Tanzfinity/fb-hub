"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { roleAnswer } from "@/core/access-help";
import { FORBIDDEN_ALLERGENS_DIGEST, isRefusal } from "@/core/permissions";
import { NoAccess, useAccessHelp } from "./access-help";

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
  const access = useAccessHelp();
  // A refusal is not a fault: trying again would never help.
  if (isRefusal(error.digest))
    return (
      <NoAccess
        title={t("forbiddenTitle")}
        answer={roleAnswer(access?.help ?? null, error.digest === FORBIDDEN_ALLERGENS_DIGEST)}
      />
    );
  return (
    <>
      <h1 className="text-3xl font-extrabold">{t("errorTitle")}</h1>
      <p className="text-muted-foreground max-w-md">{t("errorBody")}</p>
      <Button onClick={retryFor(error, reset, () => window.location.reload())}>{t("retry")}</Button>
    </>
  );
}
