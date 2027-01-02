import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LifeBuoy } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { PublicFooter } from "@/components/legal/public-footer";

export default async function HelpLayout({ children }: LayoutProps<"/help">) {
  const t = await getTranslations("help");
  return (
    <div
      data-look="sunrise-colours"
      className="brand-navy bg-background flex min-h-full flex-1 flex-col"
    >
      <header className="border-border bg-header border-b">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-3 py-4 sm:gap-3 sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="shrink-0">
              <Logo className="max-sm:gap-1.5 max-sm:[&_.font-display]:text-base max-sm:[&_svg]:size-7" />
            </Link>
            <Link
              href="/help"
              className="text-muted-foreground hover:text-foreground hidden items-center gap-1.5 border-l pl-3 text-sm font-medium sm:inline-flex"
            >
              <LifeBuoy className="size-4" aria-hidden />
              {t("nav.home")}
            </Link>
          </div>
          <nav aria-label={t("nav.label")} className="flex items-center gap-1 sm:gap-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="text-foreground hover:bg-surface-muted px-0 font-semibold sm:px-4"
            >
              <Link href="/sign-in">{t("nav.signIn")}</Link>
            </Button>
            <Button asChild variant="primary" size="sm" className="px-2.5 sm:px-4">
              <Link href="/request-access?for=demo">{t("nav.demo")}</Link>
            </Button>
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <div className="border-border bg-surface border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-6 sm:px-8">
          <p className="text-muted-foreground text-xs">{t("disclaimer")}</p>
          <PublicFooter />
        </div>
      </div>
    </div>
  );
}
