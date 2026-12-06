import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getMfaLevel } from "@/core/mfa";

/**
 * Shown instead of sensitive HR or pay data until this session has passed
 * two-step sign-in. Sends the person to verify (or to set it up first).
 */
export async function MfaRequired({
  next,
  title,
  hints,
}: {
  next: string;
  title?: string;
  /** Wording for what is protected, when it is not HR or pay. */
  hints?: { verify: string; setup: string };
}) {
  const t = await getTranslations("mfa.required");
  const level = await getMfaLevel();
  const hasApp = level.next === "aal2";
  const href = hasApp
    ? `/verify?next=${encodeURIComponent(next)}`
    : `/account/security?next=${encodeURIComponent(next)}`;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="text-accent-text size-5" aria-hidden />
          {title ?? t("title")}
        </CardTitle>
        <CardDescription>
          {hasApp ? (hints?.verify ?? t("verifyHint")) : (hints?.setup ?? t("setupHint"))}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href={href}>{hasApp ? t("verify") : t("setup")}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
