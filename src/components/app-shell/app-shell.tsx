import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { Bell, LogOut, MapPin, Search } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { SignOutForm } from "@/components/push/sign-out-form";
import { isFrontline, type OrganisationSummary, type Workspace } from "@/core/tenancy";
import type { Property } from "@/core/properties";
import { formatDateTime } from "@/core/time";
import { AccountMenu } from "./account-menu";
import { JumpBox } from "./jump-box";
import { buildManagerTabs, buildNav, buildStaffTabs } from "./nav-items";
import { flattenNav } from "./nav-model";
import { initialsOf } from "./initials";
import { PropertySelect, SidebarToggle } from "./shell-controls";
import { SidebarNav } from "./sidebar-nav";
import { BottomTabLink, type NavItem } from "./nav-link";

/**
 * Authenticated workspace chrome. Navigation is derived from the user's
 * permissions and enabled modules, so employees only see what applies to them.
 * (Hiding links is a convenience — server code and RLS enforce access.)
 */
export async function AppShell({
  workspace,
  organisations,
  property,
  properties,
  scopeAll,
  unreadCount,
  children,
}: {
  workspace: Workspace;
  organisations: OrganisationSummary[];
  property: Property | null;
  properties: Property[];
  /** "All properties" chosen for the overview (two or more properties). */
  scopeAll: boolean;
  unreadCount: number;
  children: React.ReactNode;
}) {
  const t = await getTranslations("app");
  const tc = await getTranslations("common");
  const tl = await getTranslations("legal");
  const base = `/app/${workspace.organisation.slug}`;

  const nav = await buildNav(workspace);
  // Phones: frontline staff get Home, Tasks, Briefing, Alerts and Me; managers get
  // Overview, Briefing, Approvals, Tasks and More (which lists everything).
  const mobileItems: NavItem[] = isFrontline(workspace)
    ? await buildStaffTabs(workspace, unreadCount)
    : await buildManagerTabs(workspace);

  // Pages for the jump box, with their group's name so "safety" finds Allergens.
  const groupOf = new Map(
    nav.entries.flatMap((e) =>
      e.kind === "group" ? e.items.map((i) => [i.href, e.label] as const) : [],
    ),
  );
  const jumpItems = flattenNav(nav).map((i) => ({
    label: i.label,
    href: i.href,
    group: groupOf.get(i.href),
  }));

  const displayName = workspace.user.fullName ?? workspace.user.email ?? "";

  return (
    <div className="flex min-h-full flex-1">
      {/* Desktop sidebar */}
      <div className="bg-surface border-border collapsed:w-[72px] relative z-30 hidden w-62 shrink-0 border-r transition-[width] lg:block print:hidden">
        <aside className="text-foreground sticky top-0 flex h-dvh flex-col">
          <div className="collapsed:justify-center collapsed:px-0 flex h-19 shrink-0 items-center px-5">
            <Link href={base} aria-label={workspace.organisation.name}>
              <span className="collapsed:hidden">
                <Logo />
              </span>
              <span className="collapsed:inline hidden">
                <LogoMark />
              </span>
            </Link>
            <SidebarToggle collapseLabel={t("collapseMenu")} expandLabel={t("expandMenu")} />
          </div>
          <SidebarNav
            model={nav}
            labels={{
              main: t("nav.mainLabel"),
              showGroup: t.raw("nav.showGroup") as string,
              hideGroup: t.raw("nav.hideGroup") as string,
              newTab: t("nav.opensInNewTab"),
            }}
          />
        </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {workspace.organisation.is_demo ? (
          <div
            data-demo-banner
            className="bg-accent text-accent-foreground flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-8"
          >
            {workspace.organisation.demo_expires_at ? (
              <>
                <span className="font-semibold">{t("demo.banner")}</span>
                <span>
                  {t("demo.expires", {
                    time: formatDateTime(workspace.organisation.demo_expires_at),
                  })}
                </span>
              </>
            ) : (
              <>
                <span className="font-semibold">{t("demo.account")}</span>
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
          </div>
        ) : null}
        {/* Top bar */}
        <header className="border-border bg-surface lg:bg-background/90 sticky top-0 z-20 flex h-16 items-center gap-2 border-b px-4 backdrop-blur sm:gap-3 sm:px-8 lg:h-19 lg:border-transparent print:hidden">
          <Link href={base} className="shrink-0 lg:hidden" aria-label={workspace.organisation.name}>
            <LogoMark />
          </Link>
          <div className="flex min-w-0 flex-1 items-center lg:flex-none">
            {properties.length > 1 && property ? (
              <PropertySelect
                orgSlug={workspace.organisation.slug}
                current={property.id}
                properties={properties}
                label={t("propertySelect")}
                allLabel={t("allProperties")}
                allInitials={initialsOf(workspace.organisation.name)}
                scopeAll={scopeAll}
                overviewHref={base}
              />
            ) : (
              <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm">
                <MapPin className="size-4 shrink-0" aria-hidden />
                <span className="truncate font-semibold">
                  {property?.name ?? t("noProperties")}
                </span>
              </p>
            )}
          </div>
          <JumpBox
            className="hidden md:block lg:order-first lg:mr-auto"
            items={jumpItems}
            searchAction={`${base}/search`}
            labels={{
              label: t("jump.label"),
              placeholder: t("jump.placeholder"),
              shortcut: t("jump.shortcut"),
              shortcutApple: t("jump.shortcutApple"),
              searchFor: t.raw("jump.searchFor") as string,
              noPages: t("jump.noPages"),
            }}
          />
          <Link
            href={`${base}/search`}
            className="text-foreground border-border bg-surface hover:bg-surface-muted flex size-11 shrink-0 items-center justify-center rounded-full border md:hidden"
            aria-label={t("search.label")}
          >
            <Search className="size-5" aria-hidden />
          </Link>
          <Link
            href={`${base}/notifications`}
            className="text-foreground border-border bg-surface hover:bg-surface-muted relative flex size-11 shrink-0 items-center justify-center rounded-full border"
            aria-label={t("notificationsLabel", { count: unreadCount })}
          >
            <Bell className="size-4.5" aria-hidden />
            {unreadCount > 0 ? (
              <span
                className="bg-danger-solid text-danger-solid-foreground absolute -top-1.5 -right-1.5 min-w-5 rounded-full px-1.5 text-center text-xs leading-5 font-extrabold tabular-nums"
                aria-hidden
              >
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            ) : null}
          </Link>
          <div className="hidden lg:block">
            <AccountMenu
              initials={initialsOf(displayName)}
              name={displayName}
              roleName={workspace.role.name}
              organisations={organisations}
              currentOrgId={workspace.organisation.id}
              showSecurity={!workspace.user.isAnonymous}
              labels={{
                account: t("account.label"),
                security: tc("security"),
                legal: tl("appCard.sidebar"),
                newTab: t("nav.opensInNewTab"),
                switchBusiness: t("account.switchBusiness"),
                newBusiness: t("account.newBusiness"),
                signOut: tc("signOut"),
              }}
            />
          </div>
          <SignOutForm className="lg:hidden">
            <button
              type="submit"
              className="text-foreground border-border bg-surface hover:bg-surface-muted flex size-11 items-center justify-center rounded-full border"
              aria-label={tc("signOut")}
            >
              <LogOut className="size-5" aria-hidden />
            </button>
          </SignOutForm>
        </header>

        <main
          id="main"
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-8 lg:pb-10"
        >
          {children}
        </main>

        {/* Mobile bottom navigation */}
        <nav
          aria-label={t("nav.mainLabel")}
          className="border-border bg-surface fixed inset-x-3 bottom-[calc(0.875rem+env(safe-area-inset-bottom))] z-20 flex h-[66px] items-stretch gap-0.5 rounded-[22px] border p-1 shadow-lg lg:hidden print:hidden"
        >
          {mobileItems.map((item) => (
            <BottomTabLink key={item.href} item={item} />
          ))}
        </nav>
      </div>
    </div>
  );
}
