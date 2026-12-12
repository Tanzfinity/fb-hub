import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import Link from "@/components/ui/link";
import {
  HEADER_AREA_COLOURS,
  HEADER_AREA_SOURCES,
  headerAreas,
  type HeaderAreaKey,
} from "@/components/app-shell/header-areas";
import { headerLabels } from "@/components/app-shell/header-labels";
import { buildNav } from "@/components/app-shell/nav-items";
import { NavIcon } from "@/components/app-shell/nav-link";
import type { NavItem } from "@/components/app-shell/nav-link";
import { formatPence } from "@/core/money";
import {
  AREA_FIGURE_SOURCES,
  areaFigures,
  type AreaFigure,
  type FigureSource,
} from "../areas/_areas/figures";
import { loadAreaInputs } from "../areas/_areas/figures-card";
import type { DashCtx } from "./registry";

export type AreaLineLabels = {
  line: string;
  ofTotal: string;
  noData: string;
  unavailable: string;
  chooseProperty: string;
  names: Partial<Record<AreaFigure["key"], string>>;
};

export type AreaCardData = {
  key: HeaderAreaKey;
  label: string;
  href: string;
  icon: NavItem["icon"];
  lines: string[];
};

/**
 * Figures the Overview's own cards already read when the page draws (request-cached). The
 * food-safety week and allergen counts are read later, on demand, so they are left out here:
 * "Your areas" adds no query (design rollout plan, Task 2).
 */
const ON_RENDER: ReadonlySet<FigureSource> = new Set<FigureSource>([
  "checks",
  "approvals",
  "shifts",
  "forecasts",
  "events",
  "labour",
]);

export function onRenderSources(sources: readonly FigureSource[]): FigureSource[] {
  return sources.filter((s) => ON_RENDER.has(s));
}

const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

/** Up to two figure lines for an area card: "Checks done: 3 of 8"; missing ones say so. */
export function areaLines(figures: AreaFigure[], l: AreaLineLabels): string[] {
  return figures.slice(0, 2).map((f) => {
    const v = f.value;
    let value: string;
    if (f.missing === "chooseProperty") value = l.chooseProperty;
    else if (f.missing === "unavailable") value = l.unavailable;
    else if (v === null) value = l.noData;
    else if (typeof v === "number") value = String(v);
    else if ("done" in v) value = fill(l.ofTotal, { done: v.done, total: v.total });
    else if ("now" in v) value = fill(l.ofTotal, { done: v.now, total: v.rostered });
    else value = formatPence(v.pence);
    return fill(l.line, { label: l.names[f.key] ?? f.key, value });
  });
}

/**
 * "Your areas" (approved FINAL-dashboard board, 12/12/2026): one card per header area the person
 * can see, each opening that area's dashboard. One calm blue accent; the area's own colour is
 * only the small disc by its icon. From 768 px; phones have the area tiles.
 */
export function YourAreasList({
  title,
  hint,
  noData,
  areas,
}: {
  title: string;
  hint: string;
  noData: string;
  areas: AreaCardData[];
}) {
  if (areas.length === 0) return null;
  return (
    <section aria-labelledby="overview-areas-title" className="max-md:hidden print:hidden">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="overview-areas-title" className="text-xl font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {hint ? <p className="text-muted-foreground text-sm">{hint}</p> : null}
      </div>
      <ul className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {areas.map((a) => (
          <li key={a.key} className="min-w-0">
            <Link
              href={a.href}
              data-area-card={a.key}
              className="bg-surface border-border shadow-card hover:bg-surface-muted flex h-full min-h-[76px] items-center gap-3.5 rounded-[18px] border px-4 py-3 transition-colors"
            >
              <span className="bg-surface-muted relative flex size-10 shrink-0 items-center justify-center rounded-xl">
                <NavIcon name={a.icon} className="text-foreground size-5" />
                <span
                  data-area-disc
                  aria-hidden
                  className="ring-surface absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2"
                  style={{ backgroundColor: HEADER_AREA_COLOURS[a.key].disc }}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{a.label}</span>
                {a.lines.length === 0 ? (
                  <span className="text-muted-foreground block truncate text-sm">{noData}</span>
                ) : (
                  a.lines.map((line, i) => (
                    <span
                      key={i}
                      className={
                        i === 0
                          ? "text-primary block truncate text-sm font-semibold"
                          : "text-muted-foreground block truncate text-[13px]"
                      }
                    >
                      {line}
                    </span>
                  ))
                )}
              </span>
              <ArrowRight aria-hidden className="text-muted-foreground size-[18px] shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Builds the cards from the header areas and the area figures' own (request-cached) loaders. */
export async function YourAreas({ ctx }: { ctx: DashCtx }) {
  const { ws } = ctx;
  const [t, tf, labels, nav] = await Promise.all([
    getTranslations("app.dashboard.areas"),
    getTranslations("areaDashboard.figures"),
    headerLabels(),
    buildNav(ws),
  ]);
  const areas = headerAreas(nav, labels.names);
  const groupOf = (k: HeaderAreaKey) => HEADER_AREA_SOURCES[k][0];
  const sources = onRenderSources([
    ...new Set(areas.flatMap((a) => AREA_FIGURE_SOURCES[groupOf(a.key)] ?? [])),
  ]);
  const inputs = await loadAreaInputs(ctx, sources);
  const lineLabels: AreaLineLabels = {
    line: t.raw("line") as string,
    ofTotal: tf.raw("ofTotal") as string,
    noData: t("noData"),
    unavailable: t("unavailable"),
    chooseProperty: t("chooseProperty"),
    names: tf.raw("labels") as AreaLineLabels["names"],
  };
  const base = `/app/${ws.organisation.slug}`;
  const cards: AreaCardData[] = areas.map((a) => ({
    key: a.key,
    label: a.label,
    href: a.home.href,
    icon: a.icon as NavItem["icon"],
    lines: areaLines(
      areaFigures(groupOf(a.key), inputs, {
        base,
        today: ctx.today,
        scopeMode: ctx.scope.mode,
      }),
      lineLabels,
    ),
  }));
  return <YourAreasList title={t("title")} hint={t("hint")} noData={t("noData")} areas={cards} />;
}
