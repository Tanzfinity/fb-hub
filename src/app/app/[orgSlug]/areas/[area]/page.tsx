import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { buildNav } from "@/components/app-shell/nav-items";
import { areaBySlug, areaLink } from "@/components/app-shell/nav-model";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace } from "@/core/tenancy";
import { formatLongDate } from "@/core/time";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { AttentionCard, SectionsCard } from "../_areas/area-dashboard";
import {
  AREA_CARD_KEYS,
  AREA_DEFAULT_WIDE,
  areaCards,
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
 * An area's own dashboard (owner, 11/12/2026): what needs attention in the area and its
 * sections. Only areas the person has a dashboard for open; anything else is "Page not found".
 * The sections come from the menu, which is already limited to what they can open.
 */
export default async function AreaPage({ params }: PageProps<"/app/[orgSlug]/areas/[area]">) {
  const { orgSlug, area } = await params;
  const ws = await getWorkspace(orgSlug);
  const entry = areaBySlug(await buildNav(ws), area);
  if (!entry) notFound();

  const surface = areaSurface(entry.key);
  const allowed = areaCards();
  const [t, template, pref, labels, names, { current }] = await Promise.all([
    getTranslations("areaDashboard"),
    getTemplate(ws, surface),
    getPreference(ws, surface),
    customiseLabels(undefined, { sizes: true }),
    cardNames("areaCards", AREA_CARD_KEYS),
    getCurrentProperty(ws),
  ]);
  const shown = layoutFor(allowed, template, pref);
  const wide = new Set(pref?.wide ?? AREA_DEFAULT_WIDE);
  const title = areaLink(entry).label;
  const sections = areaSections(entry);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        eyebrow={[current?.name, formatLongDate(new Date())].filter(Boolean).join(" · ")}
      />
      <CustomiseBoard
        orgSlug={ws.organisation.slug}
        surface={surface}
        cards={editableLayout(allowed, template, pref, [], { defaultWide: AREA_DEFAULT_WIDE })}
        names={names}
        labels={labels}
        sizes={{ fixed: [] }}
      >
        {shown.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("noCards")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            {shown.map(({ key }) => (
              <div key={key} data-card={key} className={cn(wide.has(key) && "lg:col-span-2")}>
                {key === "attention" ? (
                  <AttentionCard ws={ws} area={entry.key} locationId={current?.id} />
                ) : (
                  <SectionsCard sections={sections} />
                )}
              </div>
            ))}
          </div>
        )}
      </CustomiseBoard>
    </div>
  );
}
