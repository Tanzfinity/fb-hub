import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { PagePerson } from "@/components/forms/page-person";
import { getSessionClaims } from "@/core/auth";
import { Logo } from "@/components/brand/logo";
import { NoticeProvider } from "@/components/forms/notices";
import { AdminTabs } from "./admin-tabs";
import { Alert } from "@/components/ui/feedback";
import { consoleTwoStep, requireAdmin } from "./guard";

/** Taventra Hub's own admin area (platform admins only). */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  const person = await getSessionClaims();
  const suggest = (await consoleTwoStep()) === "suggest";
  const t = await getTranslations("platformAdmin");
  return (
    <div
      data-look="sunrise-colours"
      className="flex min-h-full flex-1 flex-col items-center px-4 py-8"
    >
      {person ? <PagePerson id={person.id} /> : null}
      <div className="flex w-full max-w-5xl flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/app" aria-label="Taventra Hub">
            <Logo />
          </Link>
          <span className="text-muted-foreground text-sm font-semibold">{t("badge")}</span>
        </div>
        {suggest ? (
          <Alert tone="warning" title={t("twoStep.title")} live={false}>
            {t("twoStep.body")}{" "}
            <Link
              href="/account/security?next=/admin"
              className="font-semibold underline underline-offset-2"
            >
              {t("twoStep.setUp")}
            </Link>
          </Alert>
        ) : null}
        <AdminTabs
          label={t("tabsLabel")}
          tabs={[
            { href: "/admin", label: t("tabs.overview") },
            { href: "/admin/businesses", label: t("tabs.businesses") },
            { href: "/admin/demos", label: t("tabs.demos") },
            { href: "/admin/plans", label: t("tabs.plans") },
            { href: "/admin/access", label: t("tabs.access") },
            { href: "/admin/regulatory", label: t("tabs.regulatory") },
            { href: "/admin/faults", label: t("tabs.faults") },
          ]}
        />
        {/* Success messages stay visible when their form goes, e.g. after ending a grant. */}
        <NoticeProvider>
          <main id="main" className="flex flex-col gap-6">
            {children}
          </main>
        </NoticeProvider>
      </div>
    </div>
  );
}
