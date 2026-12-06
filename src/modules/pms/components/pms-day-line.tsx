import { useTranslations } from "next-intl";
import { formatClock } from "@/core/time";
import { occupancyLabel, type DayFigures } from "../format";

/**
 * Rota day header: one read-only line of hotel figures ("In house 54 · Arr 12 · Dep 9 · 72%"),
 * with a full sentence for screen readers. Rendered by the rota page and passed into the
 * board, so the rota module never imports this module.
 */
export function PmsDayLine({
  figures,
  practice,
}: {
  figures: DayFigures | null;
  practice: boolean;
}) {
  const t = useTranslations("pms.dayLine");
  if (!figures) return null;
  const occupancy = occupancyLabel(figures.occupancy_pct);
  const values = {
    inHouse: figures.inhouse_rooms,
    arrivals: figures.arrivals_rooms,
    departures: figures.departures_rooms,
  };
  return (
    <span
      className="text-muted-foreground block text-[11px] font-normal tabular-nums"
      title={t("synced", { time: formatClock(figures.synced_at) })}
    >
      <span aria-hidden>
        {occupancy ? t("lineWithOccupancy", { ...values, occupancy }) : t("line", values)}
      </span>
      <span className="sr-only">
        {occupancy ? t("sentenceWithOccupancy", { ...values, occupancy }) : t("sentence", values)}
        {practice ? ` ${t("practiceFull")}` : null}
      </span>
      {practice ? (
        <span
          aria-hidden
          className="bg-warning/12 text-warning ml-1 inline-block rounded px-1 text-[10px] font-semibold"
        >
          {t("practiceShort")}
        </span>
      ) : null}
    </span>
  );
}
