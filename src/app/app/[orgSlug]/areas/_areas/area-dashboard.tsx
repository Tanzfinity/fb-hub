import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { BarChart3, LayoutGrid, ListChecks } from "lucide-react";
import { FeatureCard } from "@/components/ui/feature-card";
import { Skeleton } from "@/components/ui/feedback";
import { ActionList } from "@/components/action-centre/action-list";
import { NavIcon, type NavItem } from "@/components/app-shell/nav-link";
import type { NavGroupKey } from "@/components/app-shell/nav-model";
import type { Workspace } from "@/core/tenancy";
import { GROUPS, REPORTS } from "@/modules/reporting/reports/registry";
import { navAreaOf } from "./plan";
import { SectionCount } from "./section-count";

/** The person's open Action Centre items for this area, most urgent first. */
export async function AttentionCard({
  ws,
  area,
  locationId,
}: {
  ws: Workspace;
  area: NavGroupKey;
  locationId?: string;
}) {
  const t = await getTranslations("areaDashboard");
  return (
    <FeatureCard strip={1} icon={<ListChecks />} title={t("attentionTitle")}>
      <p className="text-muted-foreground -mt-1 text-sm">{t("attentionHint")}</p>
      <Suspense fallback={<Skeleton className="h-28 w-full rounded-lg" />}>
        <ActionList
          ws={ws}
          limit={6}
          locationId={locationId}
          only={(kind) => navAreaOf(kind) === area}
          viewAllHref={`/app/${ws.organisation.slug}/actions?nav=${area}`}
        />
      </Suspense>
    </FeatureCard>
  );
}

/** One tile per section the person can open, with the count its menu entry shows. */
export async function SectionsCard({ sections }: { sections: NavItem[] }) {
  const t = await getTranslations("areaDashboard");
  return (
    <FeatureCard strip={2} icon={<LayoutGrid />} title={t("sectionsTitle")}>
      <p className="text-muted-foreground -mt-1 text-sm">{t("sectionsHint")}</p>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map((s) => (
          <li key={s.href}>
            <Link
              href={s.href}
              className="border-border hover:bg-surface-muted flex min-h-14 items-center gap-3 rounded-lg border px-4 py-3 font-semibold transition-colors"
            >
              <span className="bg-neutral-tint text-foreground flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <NavIcon name={s.icon} className="size-5" />
              </span>
              <span className="min-w-0">{s.label}</span>
              <SectionCount item={s} />
            </Link>
          </li>
        ))}
      </ul>
    </FeatureCard>
  );
}

/**
 * Intelligence: the report groups the person can open, each with how many reports it holds
 * (each report's own rule decides; the Reports hub shows problem counts for a period).
 */
export async function ReportsCard({ ws }: { ws: Workspace }) {
  const [t, th] = await Promise.all([
    getTranslations("areaDashboard"),
    getTranslations("reportsHub.groups"),
  ]);
  const href = `/app/${ws.organisation.slug}/reports`;
  const shown = REPORTS.filter((r) => r.allowed(ws));
  const groups = GROUPS.map((g) => ({ g, n: shown.filter((r) => r.group === g).length })).filter(
    (x) => x.n > 0,
  );
  return (
    <FeatureCard strip={3} icon={<BarChart3 />} title={t("reportsTitle")} className="h-full">
      <p className="text-muted-foreground -mt-1 text-sm">{t("reportsHint")}</p>
      {groups.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("reportsNone")}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {groups.map(({ g, n }) => (
            <li key={g}>
              <Link
                href={href}
                className="border-border hover:bg-surface-muted flex min-h-14 items-center justify-between gap-3 rounded-lg border px-4 py-3 transition-colors"
              >
                <span className="font-semibold">{th(g)}</span>
                <span className="text-muted-foreground text-sm">{t("reportsCount", { n })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </FeatureCard>
  );
}
