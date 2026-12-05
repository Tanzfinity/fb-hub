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
      <PageHeader eyebrow={ws.organisation.name} title={t("more")} />
      {ws.user.isAnonymous ? null : <PushToggle />}
      <nav
        aria-label={t("more")}
        className="bg-surface border-border flex flex-col gap-1 rounded-lg border p-3"
      >
        {items.map((item) => (
          <SidebarLink key={item.href} item={item} />
        ))}
        <Link
          href="/help"
          className="text-muted-foreground hover:bg-surface-muted hover:text-foreground flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-semibold"
        >
          <LifeBuoy className="size-5" aria-hidden />
          {th("appLink")}
        </Link>
        <ThemeSwitch className="my-2" />
        <SignOutForm>
          <button
            type="submit"
            className="text-muted-foreground hover:bg-surface-muted hover:text-foreground flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-semibold"
          >
            <LogOut className="size-5" aria-hidden />
            {tc("signOut")}
          </button>
        </SignOutForm>
      </nav>
      <LegalLinksCard />
    </div>
  );
}
