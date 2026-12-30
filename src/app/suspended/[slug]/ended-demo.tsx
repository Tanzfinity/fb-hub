import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { signOut } from "@/app/(auth)/actions";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { listMyOrganisations, type EndedDemo } from "@/core/tenancy";
import { contractEndDate } from "@/core/time";

/** What the people of a demo see after its last day, until it is extended or bought. */
export async function EndedDemoPage({ demo }: { demo: EndedDemo }) {
  const t = await getTranslations("suspended");
  const others = await listMyOrganisations();
  return (
    <div
      data-look="sunrise-colours"
      className="flex min-h-full flex-1 flex-col items-center px-4 py-12"
    >
      <Link href="/" className="mb-8" aria-label="Taventra Hub home">
        <Logo />
      </Link>
      <main id="main" className="flex w-full max-w-lg flex-col gap-4">
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] break-words sm:text-[30px]">
          {t("demoHeading", { name: demo.name })}
        </h1>
        <p className="font-medium">{t("demoSince", { date: contractEndDate(demo.ended_at) })}.</p>
        {demo.kind === "sample" ? (
          <p>{t("sampleGone")}</p>
        ) : demo.kept_until ? (
          <>
            <p>{t("demoKept", { date: contractEndDate(demo.kept_until) })}</p>
            <p>{t("demoGoOn")}</p>
          </>
        ) : (
          <p>{t("demoDeleting")}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/request-access" className={buttonVariants({ size: "lg" })}>
            {t("demoContact")}
          </Link>
          <form action={signOut}>
            <button type="submit" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              {t("signOut")}
            </button>
          </form>
        </div>
        {others.length > 0 ? (
          <Link href="/app" className="text-primary text-sm font-semibold hover:underline">
            {t("other")}
          </Link>
        ) : null}
      </main>
    </div>
  );
}
