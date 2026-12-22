import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { TabCountsFromPage } from "@/components/app-shell/tab-counts-from-page";
import { buildNav } from "@/components/app-shell/nav-items";
import { NavIcon } from "@/components/app-shell/nav-link";
import { areaBySlug, areaLink } from "@/components/app-shell/nav-model";
import { Skeleton } from "@/components/ui/feedback";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import { loadMenuScope } from "@/core/home";
import { getPropertyScope } from "@/core/properties";
import { getWorkspace } from "@/core/tenancy";
import { formatLongDate, londonToday } from "@/core/time";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { parseMonth } from "../../_dashboard/format";
import { DASHBOARD_CARDS, type DashCtx } from "../../_dashboard/registry";
import { AttentionCard, ReportsCard, SectionsCard } from "../_areas/area-dashboard";
import { FiguresCard, hasFigures } from "../_areas/figures-card";
import { NeedsYouPanel } from "../_areas/needs-you-panel";
import {
  ALWAYS_WIDE,
  AREA_DEFAULT_WIDE,
  AREA_OWN_CARDS,
  areaCards,
  areaColourClass,
  areaSections,
  areaSurface,
} from "../_areas/plan";

export async function generateMetadata({
  params,
}: PageProps<"/app/[orgSlug]/areas/[area]">): Promise<Metadata> {
  const { orgSlug, area } = await params;
  const entry = areaBySlug(await buildNav(await getWorkspace(orgSlug)), area);
  // An unknown area keeps the not-found page's own title.
  return entry ? { title: areaLink(entry).label } : {};
}

/**
 * An area's own dashboard (owner, 11/12/2026): what needs attention in the area, its key
 * figures, its sections and the Overview's cards that belong to it. Only areas the person has a
 * dashboard for open; anything else is "Page not found". Sections come from the menu and cards
 * from the Overview registry, each with its own module and permission gate. Those figures cover
 * the whole property, so someone limited to their departments gets neither the figures nor the
 * Overview's cards, and only the areas in their own menu.
 */
export default async function AreaPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/areas/[area]">) {
  const { orgSlug, area } = await params;
  const ws = await getWorkspace(orgSlug);
  const entry = areaBySlug(await buildNav(ws), area);
  if (!entry) notFound();

  const surface = areaSurface(entry.key);
  const [scope, sp] = await Promise.all([getPropertyScope(ws), searchParams]);
  const today = londonToday();
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (k !== "month" && typeof v === "string") query[k] = v;
  const ctx: DashCtx = { ws, scope, today, month: parseMonth(sp.month, today), query };
  const overview = new Map(DASHBOARD_CARDS.map((c) => [c.key as string, c]));
  const ownOnly = (await loadMenuScope(ws)) !== null;
  const allowed = areaCards(entry.key, {
    overviewCard: (k) => !ownOnly && !!overview.get(k)?.visible(ctx),
    figures: !ownOnly && hasFigures(ws, entry.key),
  });
  const own = new Set<string>(AREA_OWN_CARDS);
  const ownKeys = allowed.map((c) => c.key).filter((k) => own.has(k));
  const overviewKeys = allowed.map((c) => c.key).filter((k) => !own.has(k));

  const [t, template, pref, labels, ownNames, overviewNames] = await Promise.all([
    getTranslations("areaDashboard"),
    getTemplate(ws, surface),
    getPreference(ws, surface),
    customiseLabels(undefined, { sizes: true }),
    cardNames("areaCards", ownKeys),
    cardNames("dashboardCards", overviewKeys),
  ]);
  const shown = layoutFor(allowed, template, pref);
  const wide = new Set([...(pref?.wide ?? AREA_DEFAULT_WIDE), ...ALWAYS_WIDE]);
  const link = areaLink(entry);
  const title = link.label;
  const sections = areaSections(entry);

  const render = (key: string) => {
    switch (key) {
      case "attention":
        return <AttentionCard ws={ws} area={entry.key} locationId={scope.current?.id} />;
      case "figures":
        return <FiguresCard ctx={ctx} area={entry.key} />;
      case "sections":
        return <SectionsCard sections={sections} />;
      case "reports":
        return <ReportsCard ws={ws} />;
      default: {
        const card = overview.get(key);
        return card ? <card.Card ctx={ctx} /> : null;
      }
    }
  };

  return (
    // Visual only: the area's own colour (disc, pale tint, dark shade) on the header and tiles.
    <div
      className={cn(
        "header-area flex flex-col gap-6 [--page-accent:var(--area-dark)]",
        areaColourClass(entry.key),
      )}
    >
      <Suspense fallback={null}>
        <TabCountsFromPage ws={ws} />
      </Suspense>
      <PageHeader
        title={title}
        icon={<NavIcon name={link.icon} />}
        kicker={[formatLongDate(new Date()), scope.current?.name].filter(Boolean).join(" · ")}
        visual={
          <Suspense fallback={<Skeleton className="h-56 w-full rounded-[26px]" />}>
            <NeedsYouPanel ws={ws} area={entry.key} locationId={scope.current?.id} />
          </Suspense>
        }
      />
      <CustomiseBoard
        orgSlug={ws.organisation.slug}
        surface={surface}
        cards={editableLayout(allowed, template, pref, [], { defaultWide: AREA_DEFAULT_WIDE })}
        names={{ ...ownNames, ...overviewNames }}
        labels={labels}
        sizes={{ fixed: [...ALWAYS_WIDE] }}
      >
        {shown.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noCards")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {shown.map(({ key }) => (
              <div key={key} data-card={key} className={cn(wide.has(key) && "lg:col-span-2")}>
                <Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
                  {render(key)}
                </Suspense>
              </div>
            ))}
          </div>
        )}
      </CustomiseBoard>
    </div>
  );
}
