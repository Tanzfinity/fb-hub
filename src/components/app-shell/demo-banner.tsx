import { getTranslations } from "next-intl/server";
import { SignOutForm } from "@/components/push/sign-out-form";
import Link from "@/components/ui/link";
import { formatDateTime } from "@/core/time";

/**
 * The strip above the header on every demo page. A named region (its first words), because it
 * sits outside the header and main landmarks.
 */
export async function DemoBanner({ expiresAt }: { expiresAt: string | null }) {
  const t = await getTranslations("app");
  return (
    <section
      data-demo-banner
      aria-labelledby="demo-banner-title"
      className="bg-accent text-accent-foreground flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-8"
    >
      {expiresAt ? (
        <>
          <span id="demo-banner-title" className="font-semibold">
            {t("demo.banner")}
          </span>
          <span>{t("demo.expires", { time: formatDateTime(expiresAt) })}</span>
        </>
      ) : (
        <>
          <span id="demo-banner-title" className="font-semibold">
            {t("demo.account")}
          </span>
          <span>{t("demo.accountNote")}</span>
        </>
      )}
      <Link href="/request-access" className="font-semibold underline underline-offset-2">
        {t("demo.requestAccess")}
      </Link>
      <SignOutForm className="ml-auto">
        <button type="submit" className="font-semibold underline underline-offset-2">
          {t("demo.exit")}
        </button>
      </SignOutForm>
    </section>
  );
}
