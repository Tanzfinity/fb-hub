import Link from "@/components/ui/link";
import type { LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { CompanyDetails } from "@/components/legal/company-details";

/** Header and footer for public pages outside the landing page (/legal, /integrations). */
export async function PublicShell({
  section,
  children,
}: {
  section: { href: string; label: string; icon: LucideIcon; navLabel: string };
  children: React.ReactNode;
}) {
  const t = await getTranslations("legal");
  const Icon = section.icon;
  return (
    <div
      data-look="sunrise-colours"
      className="brand-navy bg-background flex min-h-full flex-1 flex-col"
    >
      <header className="border-border bg-header border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="shrink-0">
              <Logo />
            </Link>
            <Link
              href={section.href}
              className="text-muted-foreground hover:text-foreground hidden items-center gap-1.5 border-l pl-3 text-sm font-medium sm:inline-flex"
            >
              <Icon className="size-4" aria-hidden />
              {section.label}
            </Link>
          </div>
          <nav aria-label={section.navLabel} className="flex items-center gap-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="text-foreground hover:bg-surface-muted hidden font-semibold sm:inline-flex"
            >
              <Link href="/sign-in">{t("nav.signIn")}</Link>
            </Button>
            <Button asChild variant="primary" size="sm">
              <Link href="/request-access?for=demo">{t("nav.demo")}</Link>
            </Button>
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-border bg-surface border-t">
        <CompanyDetails className="text-muted-foreground mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-6 text-xs sm:px-8" />
      </footer>
    </div>
  );
}
