import { getTranslations } from "next-intl/server";
import { Brush, ShieldCheck, Users, Wrench, type LucideIcon } from "lucide-react";
import { bar3d } from "@/components/charts/bar3d";
import { SHADE } from "@/components/charts/frame";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Workspace } from "@/core/tenancy";
import { gates } from "./gates";
import type { Loaded } from "./data";
import {
  healthStatus,
  overallHealth,
  type HealthArea,
  type HealthAreaKey,
  type HealthStatus,
} from "./health";

/**
 * Operational Health (approved boards, 08/12/2026; calculation approved 09/12/2026, see
 * `docs/superpowers/specs/2026-12-08-operational-health-score.md`). The ring card in the KPI
 * row and the by-area card, both from `loadHealth` (one query). Every score comes from
 * records kept in the app; with too few records an area says "Not enough data yet" and the
 * ring says "No data yet", never 0% or 100%. The status always has words beside its colour.
 */

/** Colours per status: text and ring/bar fills use the status tokens (contrast checked). */
const TONE: Record<HealthStatus, { stroke: string; fill: string; pill: string }> = {
  // Bars in the calm chart blue (FINAL-dashboard board); the ring and pill keep the green.
  onTrack: {
    stroke: "stroke-success",
    fill: "bg-chart-line",
    pill: "bg-success-tint text-success",
  },
  attention: {
    stroke: "stroke-warning",
    fill: "bg-warning",
    pill: "bg-warning-tint text-warning",
  },
  atRisk: { stroke: "stroke-danger", fill: "bg-danger", pill: "bg-danger-tint text-danger" },
};

/** Circumference of the ring (r = 41). */
const RING = 2 * Math.PI * 41;

/** The ring card, on the health page and Home. */
export async function HealthPanel({ health }: { health: Loaded<HealthArea[]> }) {
  const t = await getTranslations("app.dashboard.health");
  const overall = health.data ? overallHealth(health.data) : null;
  const score = overall?.score ?? null;
  const status = score === null ? null : healthStatus(score);
  return (
    <Card
      data-health={health.error ? "failed" : score === null ? "noData" : status}
      className="flex h-full min-w-0 flex-col justify-center gap-3 px-5 py-4 sm:px-6"
    >
      <div className="flex min-w-0 items-center gap-4 sm:gap-5">
        <svg
          viewBox="0 0 96 96"
          role={score === null ? undefined : "img"}
          aria-hidden={score === null ? true : undefined}
          aria-label={
            score === null || !status
              ? undefined
              : t("ringLabel", { score, status: t(`status.${status}`) })
          }
          focusable="false"
          className="size-20 shrink-0 sm:size-24"
        >
          <circle
            cx="48"
            cy="48"
            r="41"
            fill="none"
            strokeWidth="8"
            className="stroke-chart-track"
          />
          {score !== null && status && (
            <>
              <circle
                data-arc
                cx="48"
                cy="48"
                r="41"
                fill="none"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${((RING * score) / 100).toFixed(1)} ${RING.toFixed(1)}`}
                transform="rotate(-90 48 48)"
                className={TONE[status].stroke}
              />
              {/* A light along the ring, for the same length as the score. */}
              {score > 0 && (
                <circle
                  data-shade
                  aria-hidden
                  cx="48"
                  cy="48"
                  r="41"
                  fill="none"
                  stroke="white"
                  strokeOpacity={0.34}
                  strokeWidth={8 / 3}
                  strokeLinecap="round"
                  strokeDasharray={`${((RING * score) / 100).toFixed(1)} ${RING.toFixed(1)}`}
                  transform="rotate(-90 48 48)"
                  className={SHADE}
                />
              )}
              <text
                x="48"
                y="56"
                textAnchor="middle"
                className="fill-foreground text-[24px] font-bold"
              >
                {score}%
              </text>
            </>
          )}
        </svg>
        <div className="flex min-w-0 flex-col items-start gap-1.5">
          <h2 className="text-[17px] leading-snug font-semibold">{t("title")}</h2>
          {health.error === "failed" ? (
            <p role="status" className="text-muted-foreground text-sm">
              {t("failed")}
            </p>
          ) : score === null || !status || !overall ? (
            <>
              <p className="text-muted-foreground text-sm font-medium">{t("noData")}</p>
              {(health.data?.length ?? 0) > 0 && (
                <p className="text-muted-foreground text-xs">{t("noDataHint")}</p>
              )}
            </>
          ) : (
            <>
              <span
                data-status={status}
                className={cn("rounded-full px-3 py-0.5 text-sm font-semibold", TONE[status].pill)}
              >
                {t(`status.${status}`)}
              </span>
              {overall.change !== null && (
                <p className="text-muted-foreground text-sm">
                  {overall.change === 0
                    ? t("noChange")
                    : t("change", {
                        change: `${overall.change > 0 ? "+" : "−"}${Math.abs(overall.change)}`,
                      })}
                </p>
              )}
            </>
          )}
        </div>
      </div>
      {!health.error && (
        <p className="text-muted-foreground text-xs leading-snug">
          {t("basis")} {t("disclaimer")}
        </p>
      )}
    </Card>
  );
}

/**
 * The four areas in board order, each shown only to people who can already see that area's
 * records on the Overview: food safety and cleaning with the food safety records gate (the
 * food safety card's), staffing with the rota, maintenance with the maintenance module. The
 * database applies the same gates.
 */
const AREAS: { key: HealthAreaKey; icon: LucideIcon; visible: (ws: Workspace) => boolean }[] = [
  { key: "foodSafety", icon: ShieldCheck, visible: gates.foodSafety },
  { key: "cleaning", icon: Brush, visible: gates.foodSafety },
  { key: "staffing", icon: Users, visible: gates.shifts },
  { key: "maintenance", icon: Wrench, visible: gates.repairs },
];

/** Areas the person may see (pure; also the registry gate). */
export function healthAreas(ws: Workspace): HealthAreaKey[] {
  return AREAS.filter((a) => a.visible(ws)).map((a) => a.key);
}

export async function HealthByArea({
  ws,
  health,
}: {
  ws: Workspace;
  health: Loaded<HealthArea[]>;
}) {
  const shown = AREAS.filter((a) => a.visible(ws));
  if (shown.length === 0) return null;
  const t = await getTranslations("app.dashboard.health");
  return (
    <Card className="flex h-full min-w-0 flex-col gap-3 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg leading-6 font-semibold tracking-tight sm:text-xl">{t("byArea")}</h2>
        {!health.error && <p className="text-muted-foreground text-sm font-medium">{t("basis")}</p>}
      </div>
      {health.error === "failed" ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t("failed")}
        </p>
      ) : (
        <ul aria-label={t("areasLabel")} className="flex flex-1 flex-col justify-evenly gap-3">
          {shown.map(({ key, icon: Icon }) => {
            const area = health.data?.find((a) => a.key === key);
            const score = area?.score ?? null;
            const status = score === null ? null : healthStatus(score);
            const value =
              score !== null
                ? t("areaValue", { score })
                : area && area.due > 0
                  ? t("areaTooFew")
                  : t("areaNoData");
            return (
              <li
                key={key}
                data-area={key}
                className="grid grid-cols-[22px_minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 text-[15px]"
              >
                <Icon aria-hidden className="text-foreground size-[22px]" />
                <span className="truncate">{t(`areas.${key}`)}</span>
                <span
                  data-track
                  aria-hidden
                  className="bg-chart-track h-[11px] overflow-hidden rounded-full"
                >
                  {score !== null && status && (
                    <span
                      data-fill
                      data-bar3d={bar3d(score, "row")}
                      className={cn("relative block h-full rounded-full", TONE[status].fill)}
                      style={{ width: `${score}%` }}
                    />
                  )}
                </span>
                <span
                  className={cn(
                    "text-right",
                    score === null ? "text-muted-foreground text-xs" : "font-semibold",
                  )}
                >
                  {value}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
