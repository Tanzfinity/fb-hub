import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { can, canSeeSettings, type OrganisationSummary, type Workspace } from "@/core/tenancy";
import { newItemsFor, type NewItemKey } from "./new-menu-items";
import { NewMenu } from "./new-menu";
import { HEADER_WORD } from "./header-classes";
import { MyWorkLink } from "./my-work-link";
import { Breadcrumbs } from "./breadcrumbs";
import { settingsPages } from "@/core/settings-pages";
import { menuPagesFor } from "@/core/department-menu";
import { helpGuides } from "@/help/guides";
import { withHelpAndSettings } from "./jump-filter";
import type { Property } from "@/core/properties";
import { AccountMenu } from "./account-menu";
import { DemoBanner } from "./demo-banner";
import { accountMenuLinks } from "./account-links";
import { ShellCountsProvider } from "./shell-counts-provider";
import type { ShellBadge } from "./shell-counts";
import { SearchPopover } from "./jump-box";
import { initialsOf } from "./initials";
import { PropertyName, PropertySelect } from "./shell-controls";
import { Logo } from "@/components/brand/logo";
import { AppHeader } from "./app-header";
import { menuJumpPages } from "./menu-map";
import { loadMenus } from "./workspace-menus";
import { PinsEditor } from "./pins-editor";
import { RecentPageTracker } from "./recent-page-tracker";
import { PINS_SURFACE, pinKey, pinsFor } from "./pins";
import { getPreference } from "@/core/workspace-prefs";
import type { PhoneCustomiseLabels } from "@/app/app/[orgSlug]/_dashboard/phone-customise";
import { showsRegulatory } from "@/core/regulatory-badge";
import { PHONE_MENU_PANEL, PhoneContext, PhoneHeader } from "./phone-header";
import { PhoneTabBar } from "./phone-bar";
import type { MenuSheetProps } from "./phone-menu-sheet";
import { MainColumn } from "./main-column";
import { AreaTabs } from "./area-tabs";
import { phoneTabs } from "./phone-tabs";
import { NeedsProvider } from "./needs-provider";

/** A bordered control in the header: search and the person's name. */
const HEADER_CONTROL =
  "bg-surface border-input text-foreground hover:bg-surface-muted rounded-(--radius-button) border";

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
  // The approvals and Regulatory badges are read by the browser with the tab counts, at most
  // once a minute (17/12/2026; shell-counts-provider.tsx), not on every page. The counts route
  // checks the same permissions again.
  const [{ base, nav, scope, menus, settings, home, pages }, pinPref] = await Promise.all([
    loadMenus(workspace),
    getPreference(workspace, PINS_SURFACE),
  ]);
  const seesRegulatory =
    showsRegulatory(workspace) && (!scope || menuPagesFor(scope).has("/regulatory"));
  const liveBadges: ShellBadge[] = [
    // My work's one count (Phase A4) replaces the separate approvals count; the route adds
    // approvals only for approvers.
    "inbox",
    ...(seesRegulatory ? (["regulatory"] as const) : []),
  ];
  // Phones: Home, My work, Rota and Menu. Staff-level people keep their own set (Today, Rota,
  // Checklists, Me), by level.
  const isStaff = workspace.workspaceLevel === "staff";
  const tm = await getTranslations("app.menus");
  const tabs = phoneTabs(
    nav,
    base,
    {
      home: tm("home"),
      today: t("nav.today"),
      tasks: t("nav.tasks"),
      myWork: t("nav.myWork"),
      rota: t("nav.rota"),
      menu: tm("menu"),
      checklists: t("nav.checklistsTab"),
      me: t("nav.me"),
      clock: t("nav.clockTab"),
    },
    { level: workspace.workspaceLevel },
  );

  const navJumpItems = menuJumpPages({ menus, settings, pages, settingsLabel: tm("settings") });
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
  // "Pinned by you" in All pages: the person's own choice of up to six (Phase A1, 17/12/2026),
  // else Home, My work and Rota; only pages the menus offer them.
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
    scope,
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
  const propertyPicker = (tone?: "plain") =>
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
        // "All properties" belongs to the Overview, which a department manager does not have.
        overviewHref={scope ? null : base}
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
      // The person's own page, then the same links as the foot of All pages.
      links={accountMenuLinks(nav, {
        href: `${base}/me`,
        label: phone ? t("nav.me") : tm("myDetails"),
        icon: "profile",
      })}
      panelClassName={phone ? PHONE_MENU_PANEL : undefined}
      showName={!phone}
      buttonClassName={HEADER_CONTROL}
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
  // The manager phone's Menu tab opens this sheet; staff have a Me tab instead (minimal staff
  // layout, 18/12/2026).
  const menuSheet: MenuSheetProps | undefined = isStaff
    ? undefined
    : {
        menus,
        more: [
          ...(assistantPage ? [{ ...assistantPage, label: th("assistant") }] : []),
          { href: `${base}/more`, label: tm("allPages"), icon: "more" },
          ...settings,
        ],
        name: displayName,
        roleLine: t("phoneMore.roleLine", {
          role: workspace.role.name,
          business: workspace.organisation.name,
        }),
        profileHref: `${base}/me`,
        showSecurity: !workspace.user.isAnonymous,
        organisations,
        currentOrgId: workspace.organisation.id,
        labels: {
          title: tm("menu"),
          back: tm("back"),
          close: t("phoneMore.close"),
          profile: tm("myDetails"),
          account: t("phoneMore.account"),
          theme: t("phoneMore.theme"),
          security: tc("security"),
          legal: tl("appCard.sidebar"),
          newTab: t("nav.opensInNewTab"),
          switchBusiness: t("account.switchBusiness"),
          newBusiness: t("account.newBusiness"),
          signOut: tc("signOut"),
        },
      };
  const notifications = {
    href: `${base}/notifications`,
    label: t("notificationsLabel", { count: unreadCount }),
    count: unreadCount,
  };

  return (
    // Phones: edge-to-edge ground with a bottom bar. From 768 px: the two-row header.
    <ShellCountsProvider
      countsUrl={`/app/${workspace.organisation.slug}/tab-counts`}
      badges={liveBadges}
      approvalsPath={`${base}/approvals`}
    >
      <NeedsProvider url={`${base}/needs`} shared={!!scope}>
        <div className="flex min-h-full flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {workspace.organisation.is_demo ? (
              <DemoBanner expiresAt={workspace.organisation.demo_expires_at} />
            ) : null}
            {/* Staff keep their slim header: logo, alerts and their initials, with the property
              below (minimal staff layout, 18/12/2026). Managers: leaf, property, Search, New; the
              rest is in Menu and My work. */}
            {isStaff ? (
              <>
                <PhoneHeader
                  home={base}
                  notifications={notifications}
                  account={accountMenu(true)}
                />
                <PhoneContext>{propertyPicker()}</PhoneContext>
              </>
            ) : (
              <PhoneHeader
                home={base}
                property={propertyPicker("plain")}
                search={{ href: `${base}/search`, label: t("search.label") }}
                newMenu={
                  <NewMenu
                    items={newItems}
                    labels={newLabels}
                    compact
                    buttonClassName="bg-primary text-primary-foreground hover:bg-primary-hover rounded-(--radius-button)"
                  />
                }
              />
            )}
            <RecentPageTracker
              orgSlug={workspace.organisation.slug}
              hrefs={navJumpItems.map((i) => i.href)}
            />
            <AppHeader
              logo={
                <Link
                  href={base}
                  className="flex min-h-11 items-center rounded-md"
                  aria-label={tb("name")}
                >
                  <Logo />
                </Link>
              }
              property={propertyPicker("plain")}
              search={
                <SearchPopover
                  className="lg:w-full lg:max-w-md"
                  buttonLabel={t("search.label")}
                  boxText={th("searchBox")}
                  items={jumpItems}
                  searchAction={`${base}/search`}
                  labels={jumpLabels}
                  recentKey={workspace.organisation.slug}
                  buttonClassName={HEADER_CONTROL}
                />
              }
              newMenu={
                <NewMenu
                  items={newItems}
                  labels={newLabels}
                  buttonClassName="bg-primary text-primary-foreground hover:bg-primary-hover rounded-(--radius-button)"
                />
              }
              work={
                <MyWorkLink
                  href={`${base}/inbox`}
                  label={t("nav.myWork")}
                  countLabel={t.raw("myWorkLabel") as string}
                />
              }
              assistant={
                assistantPage ? (
                  <Link href={assistantPage.href} className={HEADER_WORD}>
                    {th("assistant")}
                  </Link>
                ) : undefined
              }
              account={accountMenu()}
              home={home}
              menus={menus}
              settings={settings}
              pins={pins}
              pinsEditor={pinEditor}
              labels={{
                bar: tm("bar"),
                allPages: tm("allPages"),
                menu: tm("menu"),
                pinned: tm("pinned"),
                settings: tm("settings"),
                newTab: t("nav.opensInNewTab"),
              }}
            />
            <MainColumn>
              {/* The menus replaced the row of sections above a page (24/12/2026). Staff phones have
                no menus, so they keep it. */}
              {isStaff ? (
                <div className="md:hidden">
                  <AreaTabs
                    model={nav}
                    labels={{
                      overview: t.raw("nav.areaDashboard") as string,
                      // Keeps the {area} placeholder for the client to fill in.
                      sections: t.raw("nav.areaSections") as string,
                      count: t.raw("nav.areaTabCount") as string,
                    }}
                    countsUrl={`/app/${workspace.organisation.slug}/tab-counts`}
                  />
                </div>
              ) : null}
              <Breadcrumbs menus={menus} label={t("breadcrumbs")} />
              {children}
            </MainColumn>
          </div>

          {/* Phone bottom navigation (below 768 px); the page above is padded clear of it. */}
          <PhoneTabBar tabs={tabs} label={t("nav.mainLabel")} menu={menuSheet} />
        </div>
      </NeedsProvider>
    </ShellCountsProvider>
  );
}
