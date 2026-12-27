import { getTranslations } from "next-intl/server";
import type { MenuKey } from "@/components/app-shell/menu-map";
import type { NavGroupKey } from "@/components/app-shell/nav-model";
import { Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import type { PropertyScope } from "@/core/properties";
import type { Workspace } from "@/core/tenancy";
import { cn } from "@/lib/utils";
import type { DashCtx } from "../../_dashboard/registry";
import { AREA_FIGURE_SOURCES, areaFigures, type AreaFigure } from "../../areas/_areas/figures";
import { figureWords, hasFigures, loadAreaInputs } from "../../areas/_areas/figures-card";

/** One box per header menu; labour cost is under HR & Payroll, where its page is. */
const BOXES: { menu: MenuKey; tone: BoxTone; areas: NavGroupKey[] }[] = [
  { menu: "operations", tone: "peach", areas: ["operations"] },
  { menu: "fnb", tone: "mauve", areas: ["fnb"] },
  { menu: "people", tone: "cream", areas: ["people", "finance"] },
  { menu: "safety", tone: "peach", areas: ["safety"] },
];
const ROW = "border-border flex min-h-[42px] items-center gap-3 border-t px-5 py-1.5";
/** Red when it is not zero: something is late, out of range or was missed. */
const BAD: ReadonlySet<AreaFigure["key"]> = new Set([
  "checksOverdue",
  "tempsOutOfRange",
  "incidentsOpen",
  "deliveriesRejected",
  "cleaningMissed",
]);

/** The boxes this person has figures for, by the same gates as the area dashboards. */
export const figureBoxes = (ws: Workspace) =>
  BOXES.map((b) => ({ ...b, areas: b.areas.filter((a) => hasFigures(ws, a)) })).filter(
    (b) => b.areas.length,
  );
type Box = ReturnType<typeof figureBoxes>[number];

export async function FigureBoxWaiting({ box }: { box: Box }) {
  const t = await getTranslations("app.menus.names");
  return (
    <TintBox title={t(box.menu as "operations")} tone={box.tone} raised>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden className={ROW}>
          <Skeleton className="h-4 w-full max-w-40" />
        </div>
      ))}
    </TintBox>
  );
}

/** An area's figures for today, from the loaders and words of its dashboard: no new numbers. */
export async function FigureBox({
  ws,
  scope,
  today,
  box,
}: {
  ws: Workspace;
  scope: PropertyScope;
  today: string;
  box: Box;
}) {
  const ctx: DashCtx = { ws, scope, today, month: today.slice(0, 7), query: {} };
  const [t, tm, tn, lists] = await Promise.all([
    getTranslations("areaDashboard.figures"),
    getTranslations("app.menus.names"),
    getTranslations("common"),
    Promise.all(
      box.areas.map(async (area) =>
        areaFigures(area, await loadAreaInputs(ctx, AREA_FIGURE_SOURCES[area] ?? []), {
          base: `/app/${ws.organisation.slug}`,
          today,
          scopeMode: scope.mode,
        }),
      ),
    ),
  ]);
  const { show, note } = figureWords(t);
  return (
    <TintBox data-figures={box.menu} title={tm(box.menu as "operations")} tone={box.tone} raised>
      <ul>
        {lists.flat().map((f) => {
          const more = note(f);
          const line = (
            <>
              <span className="min-w-0 flex-1 leading-[1.35]">
                {t(`labels.${f.key}`)}
                {more ? <span className="text-muted-foreground block text-sm">{more}</span> : null}
              </span>
              <b
                className={cn(
                  "tabular-nums",
                  f.missing && "text-muted-foreground font-medium",
                  BAD.has(f.key) && typeof f.value === "number" && f.value > 0
                    ? "text-(--danger-text)"
                    : undefined,
                )}
              >
                {f.missing === "unavailable"
                  ? tn("unavailable")
                  : f.missing
                    ? tn("noData")
                    : show(f)}
              </b>
            </>
          );
          return (
            <li key={f.key}>
              {f.href ? (
                <Link href={f.href} className={cn(ROW, "hover:bg-surface-muted")}>
                  {line}
                </Link>
              ) : (
                <div className={ROW}>{line}</div>
              )}
            </li>
          );
        })}
      </ul>
    </TintBox>
  );
}
