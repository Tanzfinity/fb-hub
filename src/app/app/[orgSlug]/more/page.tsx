import type { Metadata } from "next";
import { formatLongDate } from "@/core/time";
import { getTranslations } from "next-intl/server";
import {
  ChartColumn,
  CircleUser,
  ClipboardCheck,
  LayoutGrid,
  Megaphone,
  Search,
  Thermometer,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { buildNav, navGroupLabels } from "@/components/app-shell/nav-items";
import { moreAreaSections } from "@/components/app-shell/more-sections";
import { HEADER_AREA_ORDER, type HeaderAreaKey } from "@/components/app-shell/header-areas";
import { MoreMenu } from "@/components/app-shell/more-menu";
import { menuPages } from "@/components/app-shell/phone-tabs";
import { PreferencesCard } from "@/components/app-shell/preferences-card";
import { PageHeader } from "@/components/app-shell/page-header";
import { PushToggle } from "@/components/push/push-toggle";
import { LegalLinksCard } from "@/components/legal/legal-links-card";
import { getWorkspace } from "@/core/tenancy";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app.nav");
  return { title: t("more") };
}

/** The manager phone's short list (board MP4), in this order, each only when it is in the menu. */
const SHORT: { path: string; icon: LucideIcon; key: string }[] = [
  { path: "/checklists", icon: ClipboardCheck, key: "checklists" },
  { path: "/food-safety", icon: Thermometer, key: "foodSafety" },
  { path: "/issues", icon: TriangleAlert, key: "issues" },
  { path: "/briefings", icon: Megaphone, key: "briefings" },
  { path: "/staff", icon: Users, key: "people" },
  { path: "/reports", icon: ChartColumn, key: "reports" },
];

/**
 * Every page in the menu, under the header area it sits in, with a box to find one: the phone bar's
 * last tab, since the bar itself shows only the main destinations. On a manager's phone (board MP4,
 * owner approved 18/12/2026) it opens on a search box and a short list of the most used places,
 * with "All pages" (?all=1) for the full list; from 768 px, and for staff, nothing changes.
 */
export default async function MorePage({ params, searchParams }: PageProps<"/app/[orgSlug]/more">) {
  const { orgSlug } = await params;
  const [ws, sp] = await Promise.all([getWorkspace(orgSlug), searchParams]);
  const [t, th, tm] = await Promise.all([
    getTranslations("app.nav"),
    getTranslations("app.header"),
    getTranslations("app.moreShort"),
  ]);
  const [nav, groupLabels] = await Promise.all([buildNav(ws), navGroupLabels()]);
  // Grouped like the header's 8 areas (owner, 12/12/2026); the same pages, only regrouped.
  const areaNames = Object.fromEntries(
    HEADER_AREA_ORDER.map((k) => [k, th(`areaNames.${k}`)]),
  ) as Record<HeaderAreaKey, string>;
  const base = `/app/${ws.organisation.slug}`;
  const pages = new Set(menuPages(nav).map((i) => i.href));
  const short = SHORT.filter((s) => pages.has(`${base}${s.path}`));
  // The short list is for managers' phones only; "All pages" and staff get the full list.
  const shortMode = ws.workspaceLevel !== "staff" && sp.all !== "1";
  const fullOnPhone = shortMode ? "max-md:hidden" : undefined;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader kicker={formatLongDate(new Date())} title={t("more")} />
      {shortMode ? (
        <nav aria-label={tm("label")} className="flex flex-col gap-4 md:hidden">
          <Link
            href={`${base}/search`}
            className="bg-surface border-border text-muted-foreground flex min-h-12 items-center gap-3 rounded-2xl border px-4 text-sm"
          >
            <Search className="size-5 shrink-0" aria-hidden />
            {tm("search")}
          </Link>
          {short.length ? (
            <ListRows>
              {short.map((s) => (
                <ListRow
                  key={s.path}
                  href={`${base}${s.path}`}
                  icon={s.icon}
                  title={tm(`items.${s.key}`)}
                />
              ))}
            </ListRows>
          ) : null}
          <ListRows>
            <ListRow href={`${base}/more?all=1`} icon={LayoutGrid} title={tm("allPages")} />
            <ListRow href={`${base}/me`} icon={CircleUser} title={tm("me")} />
          </ListRows>
        </nav>
      ) : null}
      <div className={cn("flex flex-col gap-6", fullOnPhone)}>
        <MoreMenu
          sections={moreAreaSections(
            nav,
            areaNames,
            groupLabels,
            t.raw("areaOverviewOf") as string,
          )}
          label={t("more")}
          searchHref={`${base}/search`}
          newTab={t("opensInNewTab")}
        />
        {ws.user.isAnonymous ? null : <PushToggle />}
        <PreferencesCard />
        <LegalLinksCard />
      </div>
    </div>
  );
}
