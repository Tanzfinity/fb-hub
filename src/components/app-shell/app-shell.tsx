import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChevronsUpDown, LogOut, MapPin, Plus } from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { signOut } from "@/app/(auth)/actions";
import { can, type OrganisationSummary, type Workspace } from "@/core/tenancy";
import { BottomTabLink, SidebarLink, type NavItem } from "./nav-link";

/**
 * Authenticated workspace chrome. Navigation is derived from the user's
 * permissions and enabled modules, so employees only see what applies to them.
 * (Hiding links is a convenience — server code and RLS enforce access.)
 */
export async function AppShell({
  workspace,
  organisations,
  locationLabel,
  children,
}: {
  workspace: Workspace;
  organisations: OrganisationSummary[];
  locationLabel: string;
  children: React.ReactNode;
}) {
  const t = await getTranslations("app");
  const tc = await getTranslations("common");
  const base = `/app/${workspace.organisation.slug}`;

  const navItems: NavItem[] = [{ href: base, label: t("nav.today"), icon: "home", exact: true }];
  const canSeeSettings =
    can(workspace, "org.manage") ||
    can(workspace, "people.view") ||
    can(workspace, "modules.manage");
  if (canSeeSettings) {
    navItems.push({ href: `${base}/settings`, label: t("nav.settings"), icon: "settings" });
  }

  const displayName = workspace.user.fullName ?? workspace.user.email ?? "";

  return (
    <div className="flex min-h-full flex-1">
      {/* Desktop sidebar */}
      <aside className="border-border bg-surface sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r lg:flex">
        <div className="flex h-16 items-center px-5">
          <Link href={base} aria-label={workspace.organisation.name}>
            <Logo />
          </Link>
        </div>
        <div className="px-3 pb-3">
          <OrganisationSwitcher
            current={workspace.organisation}
            organisations={organisations}
            label={t("workspaceSwitcher")}
            newLabel={t("newOrganisation")}
          />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-3">
          {navItems.map((item) => (
            <SidebarLink key={item.href} item={item} />
          ))}
        </nav>
        <div className="border-border border-t p-3">
          <p className="truncate px-3 text-sm font-medium">{displayName}</p>
          <p className="text-muted-foreground truncate px-3 pb-2 text-xs">{workspace.role.name}</p>
          <form action={signOut}>
            <button
              type="submit"
              className="text-muted-foreground hover:bg-surface-muted hover:text-foreground flex h-10 w-full items-center gap-3 rounded-md px-3 text-sm"
            >
              <LogOut className="size-5" aria-hidden />
              {tc("signOut")}
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="border-border bg-background/90 sticky top-0 z-20 flex h-16 items-center gap-3 border-b px-4 backdrop-blur sm:px-8">
          <Link href={base} className="lg:hidden" aria-label={workspace.organisation.name}>
            <LogoMark />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold lg:hidden">
              {workspace.organisation.name}
            </p>
            <p className="text-muted-foreground flex items-center gap-1 truncate text-xs lg:text-sm">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              {locationLabel}
            </p>
          </div>
          <form action={signOut} className="lg:hidden">
            <button
              type="submit"
              className="text-muted-foreground hover:bg-surface-muted flex size-11 items-center justify-center rounded-md"
              aria-label={tc("signOut")}
            >
              <LogOut className="size-5" aria-hidden />
            </button>
          </form>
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
          className="border-border bg-surface fixed inset-x-0 bottom-0 z-20 flex border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {navItems.map((item) => (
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
        className="border-border bg-background hover:bg-surface-muted flex h-12 cursor-pointer list-none items-center gap-2 rounded-md border px-3 text-sm font-medium [&::-webkit-details-marker]:hidden"
        aria-label={label}
      >
        <span className="min-w-0 flex-1 truncate">{current.name}</span>
        <ChevronsUpDown className="text-muted-foreground size-4" aria-hidden />
      </summary>
      <div className="border-border bg-surface absolute inset-x-0 top-full z-30 mt-1 flex flex-col rounded-md border p-1 shadow-md">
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
