import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { SignOutForm } from "@/components/push/sign-out-form";
import { can, canSeeSettings, type OrganisationSummary, type Workspace } from "@/core/tenancy";
import { newItemsFor, type NewItemKey } from "./new-menu-items";
import { NewMenu } from "./new-menu";
import { MyWorkLink } from "./my-work-link";
import { RegulatoryLink } from "./regulatory-link";
import { Breadcrumbs } from "./breadcrumbs";
import { settingsPages } from "@/core/settings-pages";
import { helpGuides } from "@/help/guides";
import { withHelpAndSettings } from "./jump-filter";
import type { Property } from "@/core/properties";
import { formatDateTime } from "@/core/time";
import { AccountMenu } from "./account-menu";
import { accountMenuLinks } from "./account-links";
import { ShellCountsProvider } from "./shell-counts-provider";
import type { ShellBadge } from "./shell-counts";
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
import { PinsEditor } from "./pins-editor";
import { RecentPageTracker } from "./recent-page-tracker";
import { PINS_SURFACE, pinKey, pinsFor } from "./pins";
import { getPreference } from "@/core/workspace-prefs";
import type { PhoneCustomiseLabels } from "@/app/app/[orgSlug]/_dashboard/phone-customise";
import { headerAreas } from "./header-areas";
import { headerLabels as getHeaderLabels } from "./header-labels";
import { flattenNav } from "./nav-model";
import { loadNeedsYou } from "./needs-you-actions";
import { showsRegulatory } from "@/core/regulatory-badge";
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

  // The approvals and Regulatory badges are read by the browser with the tab counts, at most
  // once a minute (17/12/2026; shell-counts-provider.tsx), not on every page. The counts route
  // checks the same permissions again.
  const seesRegulatory = showsRegulatory(workspace);
  const liveBadges: ShellBadge[] = [
    // My work's one count (Phase A4) replaces the separate approvals count; the route adds
    // approvals only for approvers.
    "inbox",
    ...(seesRegulatory ? (["regulatory"] as const) : []),
  ];
  const [nav, pinPref] = await Promise.all([
    buildNav(workspace),
    getPreference(workspace, PINS_SURFACE),
  ]);
  // Phones: Overview, Today, Approvals, Rota (Tasks moves up when one is missing) and More, from the menu.
  // Staff-level people get their own set (Today, Rota, Checklists, Me), by level.
  const isStaff = workspace.workspaceLevel === "staff";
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
      myWork: t("nav.myWork"),
      rota: t("nav.rota"),
      more: t("nav.more"),
      checklists: t("nav.checklistsTab"),
      me: t("nav.me"),
      clock: t("nav.clockTab"),
    },
    { level: workspace.workspaceLevel },
  );

  // Pages for the jump box, with their group's name (one-page groups too, as on the More page),
  // so "safety" finds Allergens and "rooms" finds Maintenance.
  const navJumpItems = jumpPages(
    nav,
    await navGroupLabels(),
    t.raw("nav.areaOverviewOf") as string,
  );
  // Phase A2 (17/12/2026): the jump box also finds settings pages and help guides.
  const [ts, thelp] = await Promise.all([getTranslations("settings"), getTranslations("help")]);
  const jumpItems = withHelpAndSettings(
    navJumpItems,
    canSeeSettings(workspace)
      ? settingsPages(workspace, {
          organisation: ts("nav.organisation"),
          locations: ts("nav.locations"),
          people: ts("nav.people"),
          roles: ts("nav.roles"),
          modules: ts("nav.modules"),
          integrations: ts("nav.integrations"),
        })
      : [],
    helpGuides.map((g) => ({ slug: g.slug, title: thelp(`guides.${g.slug}.title`) })),
    { settings: t("jump.groupSettings"), help: t("jump.groupHelp") },
  );

  const th = await getTranslations("app.header");
  const headerLabels = await getHeaderLabels();
  const areas = headerAreas(nav, headerLabels.names);
  // The pinned pages beside the logo: the person's own choice of up to six (Phase A1,
  // 17/12/2026), else Overview, My work and Rota; only pages the menu offers them.
  const pages = flattenNav(nav);
  const pins = pinsFor(pages, base, pinPref?.order ?? null);
  const pinEditor = (
    <PinsEditor
      orgSlug={workspace.organisation.slug}
      pages={pages.map((p) => ({ key: pinKey(p, base), name: p.label }))}
      selected={pins.map((p) => pinKey(p, base))}
      labels={t.raw("header.pins") as PhoneCustomiseLabels}
    />
  );
  const assistantPage = pages.find((p) => p.icon === "assistant");

  // "+ New" (Phase A3): the existing forms this person can open.
  const newItems = newItemsFor({
    modules: workspace.enabledModules,
    can: (p) => can(workspace, p),
    base,
  });
  const newLabels = {
    button: t("newMenu.button"),
    heading: t("newMenu.heading"),
    items: t.raw("newMenu.items") as Record<NewItemKey, string>,
  };

  const displayName = workspace.user.fullName ?? workspace.user.email ?? "";
  const jumpLabels = {
    label: t("jump.label"),
    placeholder: t("jump.placeholder"),
    shortcut: t("jump.shortcut"),
    shortcutApple: t("jump.shortcutApple"),
    searchFor: t.raw("jump.searchFor") as string,
    noPages: t("jump.noPages"),
    recent: t("jump.recent"),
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
      // On the header band (desktop and phone) the initials are a white pill with navy letters.
      buttonClassName="band-pill"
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
  // Managers' phone More tab opens a sheet (approved board, 12/12/2026); staff have a Me tab
  // instead (minimal staff layout, 18/12/2026).
  const moreSheet: MoreSheetProps | undefined = isStaff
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

  return (
    // Phones: edge-to-edge ground with a bottom bar. 768 px up: the navy rail (to 1279 px) or the
    // navy sidebar (1280 px up) flush left, and the page on the ground beside it.
    <ShellCountsProvider
      countsUrl={`/app/${workspace.organisation.slug}/tab-counts`}
      badges={liveBadges}
      approvalsPath={`${base}/approvals`}
    >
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
          {/* Staff get a slim header: logo, alerts and their initials (minimal staff layout,
              owner 18/12/2026); their pages are in the four tabs and on Me. */}
          <PhoneHeader
            home={base}
            search={isStaff ? undefined : { href: `${base}/search`, label: t("search.label") }}
            notifications={notifications}
            newMenu={
              isStaff ? undefined : (
                <NewMenu
                  items={newItems}
                  labels={newLabels}
                  compact
                  buttonClassName="band-control"
                />
              )
            }
            account={accountMenu(true)}
          />
          <PhoneContext>{propertyPicker()}</PhoneContext>
          {/* Header from 768 px: the owner's 12b menu bar (17/12/2026; board MB13). A navy header
              with the logo, the site picker, pinned pages, Regulatory, My work, + New, alerts and
              the account menu; a large search and Manager Assistant; then the area cards over its
              foot. Not sticky: it is tall, so it scrolls away with the page. */}
          <HeaderMenuProvider>
            <header data-top-header className="relative z-30 hidden md:block print:hidden">
              <div data-band className="command-band px-4 pb-16 sm:px-8">
                <div className="flex h-16 items-center gap-3 lg:gap-4">
                  <Link href={base} className="shrink-0 rounded-md" aria-label={tb("name")}>
                    <Logo tone="onDark" />
                  </Link>
                  <span aria-hidden className="command-divider shrink-0 max-lg:hidden" />
                  <div className="min-w-0 shrink-0">{propertyPicker("navy")}</div>
                  {/* Icons only below 1440 px; below 1024 px there is no room beside the site
                      picker, and the same pages are in the cards and the search. */}
                  <div className="min-w-0 max-lg:hidden">
                    <HeaderPins pins={pins} label={th("pinnedLabel")} editor={pinEditor} />
                  </div>
                  <RecentPageTracker
                    orgSlug={workspace.organisation.slug}
                    hrefs={navJumpItems.map((i) => i.href)}
                  />
                  <div className="ml-auto flex shrink-0 items-center gap-2 lg:gap-3">
                    {seesRegulatory ? (
                      <RegulatoryLink
                        href={`${base}/regulatory`}
                        label={th("regulatory")}
                        countLabel={th.raw("regulatoryCount") as string}
                        className="band-control"
                      />
                    ) : null}
                    <MyWorkLink
                      href={`${base}/inbox`}
                      label={t("nav.myWork")}
                      countLabel={t.raw("myWorkLabel") as string}
                      className="band-control"
                    />
                    <NewMenu items={newItems} labels={newLabels} buttonClassName="band-control" />
                    <NotificationsLink {...notifications} className="band-control" />
                    {accountMenu()}
                  </div>
                </div>
                <div className="mx-auto flex max-w-5xl items-center gap-3 pt-3">
                  <SearchPopover
                    size="large"
                    className="min-w-0 flex-1"
                    buttonLabel={t("search.label")}
                    boxText={th("searchBox")}
                    items={jumpItems}
                    searchAction={`${base}/search`}
                    labels={jumpLabels}
                    recentKey={workspace.organisation.slug}
                    buttonClassName="command-search"
                  />
                  {assistantPage ? (
                    <Link
                      href={assistantPage.href}
                      className="command-assistant flex h-14 shrink-0 items-center gap-2 px-5 text-base font-bold whitespace-nowrap"
                    >
                      <Sparkles className="size-5" aria-hidden />
                      <span className="max-lg:sr-only">{th("assistant")}</span>
                    </Link>
                  ) : null}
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
          <MainColumn>
            <AreaTabs
              model={nav}
              labels={{
                overview: t.raw("nav.areaDashboard") as string,
                // Keeps the {area} placeholder for the client to fill in.
                sections: t.raw("nav.areaSections") as string,
                count: t.raw("nav.areaTabCount") as string,
                home: t("nav.homeTabs"),
              }}
              countsUrl={`/app/${workspace.organisation.slug}/tab-counts`}
              names={headerLabels.names}
            />
            <Breadcrumbs model={nav} label={t("breadcrumbs")} />
            {children}
          </MainColumn>
        </div>

        {/* Phone bottom navigation (below 768 px); the page above is padded clear of it. */}
        <PhoneTabBar tabs={tabs} label={t("nav.mainLabel")} more={moreSheet} />
      </div>
    </ShellCountsProvider>
  );
}
