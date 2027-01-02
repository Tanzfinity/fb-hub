import { getTranslations } from "next-intl/server";
import { SignOutForm } from "@/components/push/sign-out-form";
import Link from "@/components/ui/link";
import type { DemoKind } from "@/core/tenancy";
import { contractEndDate, formatDateTime } from "@/core/time";
import { demoDaysLeft } from "./demo-days";

/**
 * The strip above the header on every demo page. A named region (its first words), because it
 * sits outside the header and main landmarks.
 */
export async function DemoBanner({
  expiresAt,
  kind,
}: {
  expiresAt: string | null;
  kind?: DemoKind | null;
}) {
  const t = await getTranslations("app.demo");
  // A demo that Taventra Hub gave: the days it lasts, and where to say that they want to go on.
  const given = expiresAt && (kind === "own" || kind === "sample") ? kind : null;
  const [title, note, link] = given
    ? [
        t(given === "own" ? "ownBanner" : "sampleBanner"),
        t("daysLeft", { days: demoDaysLeft(expiresAt!), date: contractEndDate(expiresAt) }),
        t(given === "own" ? "keep" : "more"),
      ]
    : expiresAt
      ? [t("banner"), t("expires", { time: formatDateTime(expiresAt) }), t("requestAccess")]
      : [t("account"), t("accountNote"), t("requestAccess")];
  return (
    <section
      data-demo-banner
      aria-labelledby="demo-banner-title"
      className="bg-box-peach text-foreground flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-8 print:hidden"
    >
      <span id="demo-banner-title" className="font-semibold">
        {title}
      </span>
      <span>{note}</span>
      <Link href="/request-access" className="font-semibold underline underline-offset-2">
        {link}
      </Link>
      {/* In their own workspace people sign out from the menu, as in any other. */}
      {given === "own" ? null : (
        <SignOutForm className="ml-auto">
          <button type="submit" className="font-semibold underline underline-offset-2">
            {t("exit")}
          </button>
        </SignOutForm>
      )}
    </section>
  );
}
