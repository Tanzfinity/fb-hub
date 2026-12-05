import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  Bell,
  ChevronsUpDown,
  LifeBuoy,
  LogOut,
  MapPin,
  Plus,
  Scale,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { SignOutForm } from "@/components/push/sign-out-form";
import { isFrontline, type OrganisationSummary, type Workspace } from "@/core/tenancy";
import type { Property } from "@/core/properties";
import { formatDateTime } from "@/core/time";
import { buildManagerTabs, buildNavSections, buildStaffTabs } from "./nav-items";
import { Breadcrumbs, PropertySelect, SidebarToggle } from "./shell-controls";
import { BottomTabLink, SidebarLink, type NavItem } from "./nav-link";
import { ThemeSwitch } from "./theme-switch";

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
  unreadCount,
  children,
}: {
  workspace: Workspace;
  organisations: OrganisationSummary[];
  property: Property | null;
  properties: Property[];
  unreadCount: number;
  children: React.ReactNode;
}) {
  const t = await getTranslations("app");
  const tc = await getTranslations("common");
  const th = await getTranslations("help");
  const tl = await getTranslations("legal");
  const base = `/app/${workspace.organisation.slug}`;

  const sections = await buildNavSections(workspace);
  // Phones: frontline staff get Home, Tasks, Briefing, Alerts and Me; managers get
  // Overview, Briefing, Approvals, Tasks and More (which lists everything).
  const mobileItems: NavItem[] = isFrontline(workspace)
    ? await buildStaffTabs(workspace, unreadCount)
    : await buildManagerTabs(workspace);

  const displayName = workspace.user.fullName ?? workspace.user.email ?? "";

  return (
    <div className="flex min-h-full flex-1">
      {/* Desktop sidebar */}
      <div className="bg-surface border-border collapsed:w-[72px] hidden w-60 shrink-0 border-r transition-[width] lg:block print:hidden">
        <aside className="text-foreground sticky top-0 flex h-dvh flex-col">
          <div className="collapsed:flex-col collapsed:justify-center collapsed:gap-2 collapsed:h-auto collapsed:py-3 flex h-16 items-center justify-between gap-2 px-4">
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
          <div className="collapsed:hidden px-3 pb-3">
            <OrganisationSwitcher
              current={workspace.organisation}
              organisations={organisations}
              label={t("workspaceSwitcher")}
              newLabel={t("newOrganisation")}
            />
          </div>
          <nav aria-label="Main" className="flex flex-1 flex-col gap-4 overflow-y-auto px-3">
            {sections.map((section) => (
              <div key={section.label} className="flex flex-col gap-0.5">
                <p className="text-muted-foreground collapsed:sr-only px-3 pb-1 text-[11px] font-semibold tracking-wider uppercase">
                  {section.label}
                </p>
                {section.items.map((item) => (
                  <SidebarLink key={item.href} item={item} />
                ))}
              </div>
            ))}
          </nav>
          <div className="border-border border-t p-3">
            <div className="collapsed:hidden">
              <p className="truncate px-3 text-sm font-medium">{displayName}</p>
              <p className="text-muted-foreground truncate px-3 pb-2 text-xs">
                {workspace.role.name}
              </p>
              <ThemeSwitch className="mb-2" />
            </div>
            {workspace.user.isAnonymous ? null : (
              <Link
                href="/account/security"
                title={tc("security")}
                className="text-muted-foreground hover:bg-surface-muted hover:text-foreground collapsed:justify-center flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm"
              >
                <ShieldCheck className="size-5" aria-hidden />
                <span className="collapsed:sr-only">{tc("security")}</span>
              </Link>
            )}
            <Link
              href="/help"
              target="_blank"
              title={th("appLink")}
              className="text-muted-foreground hover:bg-surface-muted hover:text-foreground collapsed:justify-center flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm"
            >
              <LifeBuoy className="size-5" aria-hidden />
              <span className="collapsed:sr-only">{th("appLink")}</span>
            </Link>
            <Link
              href="/legal"
              target="_blank"
              title={tl("appCard.sidebar")}
              className="text-muted-foreground hover:bg-surface-muted hover:text-foreground collapsed:justify-center flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm"
            >
              <Scale className="size-5" aria-hidden />
              <span className="collapsed:sr-only">{tl("appCard.sidebar")}</span>
            </Link>
            <SignOutForm>
              <button
                type="submit"
                title={tc("signOut")}
                className="text-muted-foreground hover:bg-surface-muted hover:text-foreground collapsed:justify-center flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm"
              >
                <LogOut className="size-5" aria-hidden />
                <span className="collapsed:sr-only">{tc("signOut")}</span>
              </button>
            </SignOutForm>
          </div>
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
        <header className="border-border bg-background/90 sticky top-0 z-20 flex h-16 items-center gap-3 border-b px-4 backdrop-blur sm:px-8 print:hidden">
          <Link href={base} className="lg:hidden" aria-label={workspace.organisation.name}>
            <LogoMark />
          </Link>
          <div className="flex min-w-0 flex-1 items-center gap-4">
            {properties.length > 1 && property ? (
              <PropertySelect
                orgSlug={workspace.organisation.slug}
                current={property.id}
                properties={properties}
                label={t("propertySelect")}
              />
            ) : (
              <p className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-sm">
                <MapPin className="size-4 shrink-0" aria-hidden />
                <span className="truncate font-semibold">
                  {property?.name ?? t("noProperties")}
                </span>
              </p>
            )}
            <Breadcrumbs sections={sections} label={t("breadcrumbs")} />
          </div>
          <form action={`${base}/search`} role="search" className="hidden md:block">
            <label htmlFor="global-search" className="sr-only">
              {t("search.label")}
            </label>
            <div className="relative">
              <Search
                className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
                aria-hidden
              />
              <input
                id="global-search"
                name="q"
                type="search"
                minLength={2}
                maxLength={80}
                placeholder={t("search.placeholder")}
                className="border-border bg-surface placeholder:text-muted-foreground focus-visible:border-primary h-9 w-56 rounded-md border pr-3 pl-8 text-sm lg:w-72"
              />
            </div>
          </form>
          <Link
            href={`${base}/search`}
            className="text-muted-foreground hover:bg-surface-muted flex size-11 items-center justify-center rounded-md md:hidden"
            aria-label={t("search.label")}
          >
            <Search className="size-5" aria-hidden />
          </Link>
          <Link
            href={`${base}/notifications`}
            className="text-muted-foreground hover:bg-surface-muted relative flex size-11 items-center justify-center rounded-md"
            aria-label={t("notificationsLabel", { count: unreadCount })}
          >
            <Bell className="size-5" aria-hidden />
            {unreadCount > 0 ? (
              <span
                className="bg-accent absolute top-2 right-2 size-2.5 rounded-full"
                aria-hidden
              />
            ) : null}
          </Link>
          <SignOutForm className="lg:hidden">
            <button
              type="submit"
              className="text-muted-foreground hover:bg-surface-muted flex size-11 items-center justify-center rounded-md"
              aria-label={tc("signOut")}
            >
              <LogOut className="size-5" aria-hidden />
            </button>
          </SignOutForm>
        </header>

        <main
          id="main"
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-8 lg:pb-10"
        >
          {children}
        </main>

        {/* Mobile bottom navigation */}
        <nav
          aria-label="Main"
          className="border-border bg-surface fixed inset-x-0 bottom-0 z-20 flex border-t pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
        >
          {mobileItems.map((item) => (
            <BottomTabLink key={item.href} item={item} />
          ))}
        </nav>
      </div>
    </div>
  );
}

function OrganisationSwitcher({
  current,
  organisations,
  label,
  newLabel,
}: {
  current: Workspace["organisation"];
  organisations: OrganisationSummary[];
  label: string;
  newLabel: string;
}) {
  return (
    <details className="group relative">
      <summary
        className="border-border hover:bg-surface-muted flex h-12 cursor-pointer list-none items-center gap-2 rounded-md border px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden"
        aria-label={label}
      >
        <span className="min-w-0 flex-1 truncate">{current.name}</span>
        <ChevronsUpDown className="text-muted-foreground size-4" aria-hidden />
      </summary>
      <div className="bg-surface text-foreground border-border absolute inset-x-0 top-full z-30 mt-2 flex flex-col rounded-md border p-1 shadow-lg">
        {organisations.map((org) => (
          <Link
            key={org.id}
            href={`/app/${org.slug}`}
            aria-current={org.id === current.id ? "true" : undefined}
            className="hover:bg-surface-muted truncate rounded-sm px-3 py-2 text-sm aria-[current=true]:font-semibold"
          >
            {org.name}
          </Link>
        ))}
        <Link
          href="/onboarding"
          className="text-muted-foreground hover:bg-surface-muted flex items-center gap-2 rounded-sm px-3 py-2 text-sm"
        >
          <Plus className="size-4" aria-hidden />
          {newLabel}
        </Link>
      </div>
    </details>
  );
}
