import { getTranslations } from "next-intl/server";
import { Brush, ShieldCheck, Users, Wrench, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { Workspace } from "@/core/tenancy";
import { gates } from "./gates";

/**
 * Operational Health (approved boards, 08/12/2026): the ring card in the KPI row and the
 * by-area card. The score's calculation is a separate proposal awaiting the owner's approval
 * (`docs/superpowers/specs/2026-12-08-operational-health-score.md`), so the only state is
 * "notCalculated": an empty ring and empty tracks, the words "Not calculated yet", and no
 * percentage, figure, status pill, trend or bar fill. Nothing is calculated here.
 */
export type HealthState = "notCalculated";

/** The ring card. No link: there is no health page until the score is approved. */
export async function HealthPanel({ state }: { state: HealthState }) {
  const t = await getTranslations("app.dashboard.health");
  return (
    <Card
      data-health={state}
      className="flex h-full min-w-0 items-center gap-4 px-5 py-4 sm:gap-5 sm:px-6"
    >
      <svg
        viewBox="0 0 96 96"
        aria-hidden="true"
        focusable="false"
        className="size-20 shrink-0 sm:size-24"
      >
        {/* The track only: no arc until there is an approved score to draw. */}
        <circle cx="48" cy="48" r="41" fill="none" strokeWidth="8" className="stroke-chart-track" />
      </svg>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className="text-[17px] leading-snug font-semibold">{t("title")}</h2>
        <p className="text-muted-foreground text-sm font-medium">{t(state)}</p>
      </div>
    </Card>
  );
}

type AreaKey = "foodSafety" | "cleaning" | "staffing" | "maintenance";

/**
 * The four areas in board order, each shown only to people who can already see that area's
 * records on the Overview: food safety and cleaning with the food safety records gate (the
 * food safety card's), staffing with the rota, maintenance with the maintenance module.
 */
const AREAS: { key: AreaKey; icon: LucideIcon; visible: (ws: Workspace) => boolean }[] = [
  { key: "foodSafety", icon: ShieldCheck, visible: gates.foodSafety },
  { key: "cleaning", icon: Brush, visible: gates.foodSafety },
  { key: "staffing", icon: Users, visible: gates.shifts },
  { key: "maintenance", icon: Wrench, visible: gates.repairs },
];

/** Areas the person may see (pure; also the registry gate). */
export function healthAreas(ws: Workspace): AreaKey[] {
  return AREAS.filter((a) => a.visible(ws)).map((a) => a.key);
}

export async function HealthByArea({ ws }: { ws: Workspace }) {
  const shown = AREAS.filter((a) => a.visible(ws));
  if (shown.length === 0) return null;
  const t = await getTranslations("app.dashboard.health");
  return (
    <Card className="flex h-full min-w-0 flex-col gap-3 px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg leading-6 font-semibold tracking-tight sm:text-xl">{t("byArea")}</h2>
        <p className="text-muted-foreground text-sm font-medium">{t("notCalculated")}</p>
      </div>
      <ul aria-label={t("areasLabel")} className="flex flex-1 flex-col justify-evenly gap-3">
        {shown.map(({ key, icon: Icon }) => (
          <li
            key={key}
            data-area={key}
            className="grid grid-cols-[22px_minmax(0,7rem)_minmax(0,1fr)] items-center gap-3 text-[15px]"
          >
            <Icon aria-hidden className="text-foreground size-[22px]" />
            <span className="truncate">{t(`areas.${key}`)}</span>
            {/* An empty track: no fill and no figure until the score is approved. */}
            <span data-track aria-hidden className="bg-chart-track h-[11px] rounded-full" />
          </li>
        ))}
      </ul>
    </Card>
  );
}
