import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { CalendarDays } from "lucide-react";
import { SignOutForm } from "@/components/push/sign-out-form";
import type { OrganisationSummary, Workspace } from "@/core/tenancy";
import type { Property } from "@/core/properties";
import { formatDateTime, formatLongDate } from "@/core/time";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import { AccountMenu } from "./account-menu";
import { accountMenuLinks } from "./account-links";
import { LiveCountsProvider } from "./live-badge";
import { SearchPopover } from "./jump-box";
import { buildNav, navGroupLabels } from "./nav-items";
import { jumpPages } from "./more-sections";
import { initialsOf } from "./initials";
import { PropertyName, PropertySelect } from "./shell-controls";
import { NotificationsLink } from "./notifications-link";
import { Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { AllPagesMenu } from "./all-pages-panel";
import { AreaBar } from "./area-bar";
import { HeaderMenuProvider } from "./header-menu";
import { HeaderPins } from "./header-pins";
import { headerAreas, HEADER_AREA_ORDER, type HeaderAreaKey } from "./header-areas";
import type { HeaderLabels } from "./header-menu-state";
import { flattenNav } from "./nav-model";
import { RegulatoryButton } from "./regulatory-button";
import { loadNeedsYou } from "./needs-you-actions";
import { regulatoryBadgeCount, showsRegulatory } from "@/core/regulatory-badge";
import { PHONE_MENU_PANEL, PhoneContext, PhoneHeader } from "./phone-header";
import { PhoneTabBar } from "./phone-bar";
import type { MoreSheetProps } from "./phone-more-sheet";
import { MainColumn } from "./main-column";
import { AreaTabs } from "./area-tabs";
import { phoneTabs } from "./phone-tabs";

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
  const tb = await getTranslations("brand");
  const base = `/app/${workspace.organisation.slug}`;
  // Bound server action: the dropdowns read "Needs you" items only when they open.
  const loadNeeds = loadNeedsYou.bind(null, workspace.organisation.slug);

  // Started, not awaited: the badge fills in when the count arrives (live-badge.tsx). The
  // count is null on any failure, so the badge is left off rather than showing a wrong 0.
  const approvalsCount = canApprove(workspace) ? countApprovals(workspace).catch(() => null) : null;
  // Same pattern: the Regulatory Intelligence button's count fills in when it arrives.
  const regulatoryCount = showsRegulatory(workspace)
    ? regulatoryBadgeCount(workspace).catch(() => null)
    : null;
  const nav = await buildNav(workspace);
  // Phones: Overview, Today, Approvals, Rota (Tasks moves up when one is missing) and More, from the menu.
  // Staff-level people get their own set (Home, My shifts, Tasks, Requests, More), by level.
  const tabs = phoneTabs(
    nav,
    base,
    {
      overview: t("nav.overview"),
      briefing: t("nav.briefing"),
      today: t("nav.today"),
      tasks: t("nav.tasks"),
      actionCentre: t("nav.actions"),
      approvals: t("nav.approvals"),
      rota: t("nav.rota"),
      more: t("nav.more"),
      home: t("nav.home"),
      myShifts: t("nav.myShifts"),
      requests: t("nav.requestsTab"),
      clock: t("nav.clockTab"),
    },
    { level: workspace.workspaceLevel },
  );

  // Pages for the jump box, with their group's name (one-page groups too, as on the More page),
  // so "safety" finds Allergens and "rooms" finds Maintenance.
  const jumpItems = jumpPages(nav, await navGroupLabels(), t.raw("nav.areaOverviewOf") as string);

  const th = await getTranslations("app.header");
  const byKey = (group: string) =>
    Object.fromEntries(HEADER_AREA_ORDER.map((k) => [k, th(`${group}.${k}`)])) as Record<
      HeaderAreaKey,
      string
    >;
  const headerLabels: HeaderLabels = {
    areasLabel: th("areasLabel"),
    short: byKey("areas"),
    names: byKey("areaNames"),
    pagesOf: th.raw("pagesOf") as string,
    needsYou: th("needsYou"),
    nothingNeedsYou: th("nothingNeedsYou"),
    loading: th("loading"),
    loadError: th("loadError"),
    retry: th("retry"),
    openDashboard: th.raw("openDashboard") as string,
    allPages: th("allPages"),
    allPagesTitle: th("allPagesTitle"),
    soon: th("soon"),
    businessLinks: th("businessLinks"),
    findPage: th("findPage"),
    findPagePlaceholder: th("findPagePlaceholder"),
    noMatches: th("noMatches"),
    dashboard: th("dashboard"),
    newTab: t("nav.opensInNewTab"),
    lines: t.raw("nav.lines") as Record<string, string>,
    regulatory: th.raw("regulatory") as HeaderLabels["regulatory"],
  };
  const areas = headerAreas(nav, headerLabels.names);
  // The pinned pages beside the logo (approved board): Overview, Today, Approvals and Rota.
  const pages = flattenNav(nav);
  const pins = [
    ...nav.pinned,
    ...["today", "approvals", "rota"].flatMap((icon) => pages.filter((p) => p.icon === icon)),
  ];
  const assistantPage = pages.find((p) => p.icon === "assistant");

  const displayName = workspace.user.fullName ?? workspace.user.email ?? "";
  const jumpLabels = {
    label: t("jump.label"),
    placeholder: t("jump.placeholder"),
    shortcut: t("jump.shortcut"),
    shortcutApple: t("jump.shortcutApple"),
    searchFor: t.raw("jump.searchFor") as string,
    noPages: t("jump.noPages"),
  };
  const propertyPicker = (tone?: "navy") =>
    properties.length > 1 && property ? (
      <PropertySelect
        tone={tone}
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
      <PropertyName name={property?.name ?? t("noProperties")} tone={tone} />
    );
  const accountMenu = (phone?: boolean) => (
    <AccountMenu
      initials={initialsOf(displayName)}
      name={displayName}
      roleName={workspace.role.name}
      organisations={organisations}
      currentOrgId={workspace.organisation.id}
      showSecurity={!workspace.user.isAnonymous}
      // Phones have no Me tab: the person's own page is in the account menu.
      // The same three links as the foot of All pages (Properties, Settings, Help; each only
      // when permitted), after the person's own page on phones (they have no Me tab).
      links={accountMenuLinks(
        nav,
        phone ? { href: `${base}/me`, label: t("nav.me"), icon: "profile" } : undefined,
      )}
      panelClassName={phone ? PHONE_MENU_PANEL : undefined}
      above={phone ? "[data-bottom-bar]" : undefined}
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
  );
  // Managers' phone More tab opens a sheet (approved board, 12/12/2026); staff keep the /more
  // link until their own phone app is designed.
  const moreSheet: MoreSheetProps | undefined =
    workspace.workspaceLevel === "staff"
      ? undefined
      : {
          initials: initialsOf(displayName),
          name: displayName,
          roleLine: t("phoneMore.roleLine", {
            role: workspace.role.name,
            business: workspace.organisation.name,
          }),
          profileHref: `${base}/me`,
          allPagesHref: `${base}/more`,
          links: accountMenuLinks(nav),
          showSecurity: !workspace.user.isAnonymous,
          organisations,
          currentOrgId: workspace.organisation.id,
          labels: {
            title: t("phoneMore.title"),
            close: t("phoneMore.close"),
            profile: t("phoneMore.profile"),
            allPages: t("phoneMore.allPages"),
            allPagesHint: t("phoneMore.allPagesHint"),
            yourBusiness: t("phoneMore.yourBusiness"),
            support: t("phoneMore.support"),
            account: t("phoneMore.account"),
            theme: t("phoneMore.theme"),
            security: tc("security"),
            legal: tl("appCard.sidebar"),
            newTab: t("nav.opensInNewTab"),
            switchBusiness: t("account.switchBusiness"),
            newBusiness: t("account.newBusiness"),
            signOut: tc("signOut"),
            hints: t.raw("phoneMore.hints") as Record<string, string>,
          },
        };
  const notifications = {
    href: `${base}/notifications`,
    label: t("notificationsLabel", { count: unreadCount }),
    count: unreadCount,
  };
  const regulatory = regulatoryCount
    ? {
        href: `${base}/regulatory`,
        label: t("regulatoryLabel"),
        countLabel: t.raw("regulatoryCount") as string,
        count: regulatoryCount,
      }
    : null;

  return (
    // Phones: edge-to-edge ground with a bottom bar. 768 px up: the navy rail (to 1279 px) or the
    // navy sidebar (1280 px up) flush left, and the page on the ground beside it.
    <LiveCountsProvider approvals={approvalsCount}>
      <div className="flex min-h-full flex-1">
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
          <PhoneHeader
            home={base}
            search={{ href: `${base}/search`, label: t("search.label") }}
            notifications={notifications}
            regulatory={regulatory}
            account={accountMenu(true)}
          />
          <PhoneContext>{propertyPicker()}</PhoneContext>
          {/* Header from 768 px (owner, 12/12/2026): logo, pinned pages, search, Regulatory,
              Manager Assistant, alerts and the account menu; then the area buttons. */}
          <HeaderMenuProvider>
            <header
              data-top-header
              className="border-border bg-surface sticky top-0 z-30 hidden border-b md:block print:hidden"
            >
              <div className="flex h-16 items-center gap-3 px-4 sm:px-8 lg:gap-4">
                <Link href={base} className="shrink-0 rounded-md" aria-label={tb("name")}>
                  <Logo />
                </Link>
                <HeaderPins pins={pins} label={th("pinnedLabel")} />
                <div className="ml-auto flex shrink-0 items-center gap-2 lg:gap-3">
                  <SearchPopover
                    buttonLabel={t("search.label")}
                    items={jumpItems}
                    searchAction={`${base}/search`}
                    labels={jumpLabels}
                  />
                  {regulatory ? (
                    <RegulatoryButton
                      base={regulatory.href}
                      label={regulatory.label}
                      countLabel={regulatory.countLabel}
                      count={regulatory.count}
                      labels={headerLabels}
                      load={loadNeeds}
                    />
                  ) : null}
                  {assistantPage ? (
                    <Link
                      href={assistantPage.href}
                      className="gloss-assistant glass-rim flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold whitespace-nowrap"
                    >
                      <Sparkles className="size-4" aria-hidden />
                      <span className="max-xl:sr-only">{th("assistant")}</span>
                    </Link>
                  ) : null}
                  <NotificationsLink {...notifications} className="glass-button text-foreground" />
                  {accountMenu()}
                </div>
              </div>
              <AreaBar
                areas={areas}
                labels={headerLabels}
                allPagesHref={`${base}/more`}
                allPages={<AllPagesMenu model={nav} areas={areas} labels={headerLabels} />}
                load={loadNeeds}
              />
            </header>
          </HeaderMenuProvider>
          {/* The page's context: which property, and today's date. */}
          <div className="border-border bg-surface-muted hidden items-center gap-3 border-b px-4 py-2 text-sm sm:px-8 md:flex print:hidden">
            {propertyPicker()}
            <p className="text-muted-foreground flex items-center gap-2 whitespace-nowrap">
              <CalendarDays className="size-4" aria-hidden />
              {formatLongDate(new Date())}
            </p>
          </div>

          <MainColumn>
            <AreaTabs
              model={nav}
              labels={{
                overview: t("nav.areaOverview"),
                // Keeps the {area} placeholder for the client to fill in.
                sections: t.raw("nav.areaSections") as string,
              }}
            />
            {children}
          </MainColumn>
        </div>

        {/* Phone bottom navigation (below 768 px); the page above is padded clear of it. */}
        <PhoneTabBar tabs={tabs} label={t("nav.mainLabel")} more={moreSheet} />
      </div>
    </LiveCountsProvider>
  );
}
