import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { LifeBuoy, LogOut } from "lucide-react";
import { buildNavItems } from "@/components/app-shell/nav-items";
import { SidebarLink } from "@/components/app-shell/nav-link";
import { ThemeSwitch } from "@/components/app-shell/theme-switch";
import { PageHeader } from "@/components/app-shell/page-header";
import { PushToggle } from "@/components/push/push-toggle";
import { SignOutForm } from "@/components/push/sign-out-form";
import { LegalLinksCard } from "@/components/legal/legal-links-card";
import { getWorkspace } from "@/core/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.nav");
  return { title: t("more") };
}

/** Full navigation for phones, where the bottom bar shows only the main destinations. */
export default async function MorePage({ params }: PageProps<"/app/[orgSlug]/more">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("app.nav");
  const tc = await getTranslations("common");
  const th = await getTranslations("help");
  const items = await buildNavItems(ws);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("more")} />
      {ws.user.isAnonymous ? null : <PushToggle />}
      <nav
        aria-label={t("more")}
        className="bg-surface border-border flex flex-col gap-0.5 rounded-md border p-2 shadow-md"
      >
        {items.map((item) => (
          <SidebarLink key={item.href} item={item} variant="list" />
        ))}
        <Link
          href="/help"
          className="text-foreground hover:bg-surface-muted flex min-h-11 w-full items-center gap-3 rounded-full px-3.5 text-[15px] font-medium"
        >
          <LifeBuoy className="text-muted-foreground size-5" aria-hidden />
          {th("appLink")}
        </Link>
        <ThemeSwitch className="my-2" />
        <SignOutForm>
          <button
            type="submit"
            className="text-foreground hover:bg-surface-muted flex min-h-11 w-full items-center gap-3 rounded-full px-3.5 text-[15px] font-medium"
          >
            <LogOut className="text-muted-foreground size-5" aria-hidden />
            {tc("signOut")}
          </button>
        </SignOutForm>
      </nav>
      <LegalLinksCard />
    </div>
  );
}
