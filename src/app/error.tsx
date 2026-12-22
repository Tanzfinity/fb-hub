"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { FORBIDDEN_DIGEST } from "@/core/permissions";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors");
  // A refusal is not a fault: trying again would never help.
  const forbidden = error.digest === FORBIDDEN_DIGEST;
  return (
    <main
      id="main"
      className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center"
    >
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
    </main>
  );
}
