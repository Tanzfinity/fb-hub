import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Scale } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { CompanyDetails } from "@/components/legal/company-details";

export default async function LegalLayout({ children }: LayoutProps<"/legal">) {
  const t = await getTranslations("legal");
  return (
    <div className="bg-background flex min-h-full flex-1 flex-col">
      <header className="border-border bg-surface border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="shrink-0">
              <Logo />
            </Link>
            <Link
              href="/legal"
              className="text-muted-foreground hover:text-foreground hidden items-center gap-1.5 border-l pl-3 text-sm font-medium sm:inline-flex"
            >
              <Scale className="size-4" aria-hidden />
              {t("nav.home")}
            </Link>
          </div>
          <nav aria-label={t("nav.label")} className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/sign-in">{t("nav.signIn")}</Link>
            </Button>
            <Button asChild variant="primary" size="sm">
              <Link href="/demo?start=1">{t("nav.demo")}</Link>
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
