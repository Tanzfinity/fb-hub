import { useTranslations } from "next-intl";
import { FlaskConical } from "lucide-react";
import { nowMs } from "@/core/time";
import { isStale, occupancyLabel, syncTime, type DayFigures } from "../format";

/**
 * Rota day header: one read-only line of hotel figures ("In house 54 · Arr 12 · Dep 9 · 72%"),
 * with a full sentence (including the sync time) for screen readers. Rendered by the rota
 * page and passed into the board, so the rota module never imports this module.
 */
export function PmsDayLine({
  figures,
  practice,
  now = nowMs(),
}: {
  figures: DayFigures | null;
  practice: boolean;
  /** The time to judge the sync time against (ms); defaults to now. */
  now?: number;
}) {
  const t = useTranslations("pms.dayLine");
  if (!figures) return null;
  const occupancy = occupancyLabel(figures.occupancy_pct);
  const values = {
    inHouse: figures.inhouse_rooms,
    arrivals: figures.arrivals_rooms,
    departures: figures.departures_rooms,
  };
  const time = syncTime(figures.synced_at, now);
  return (
    <span
      className="text-muted-foreground block text-[11px] font-normal tabular-nums"
      title={t("synced", { time })}
    >
      <span aria-hidden>
        {occupancy ? t("lineWithOccupancy", { ...values, occupancy }) : t("line", values)}
      </span>
      <span className="sr-only">
        {occupancy ? t("sentenceWithOccupancy", { ...values, occupancy }) : t("sentence", values)}{" "}
        {isStale(figures.synced_at, now)
          ? t("lastUpdatedSentence", { time })
          : t("syncedSentence", { time })}
        {practice ? ` ${t("practiceFull")}` : null}
      </span>
      {practice ? (
        <span
          aria-hidden
          className="bg-warning-tint text-warning ml-1 inline-flex items-center gap-0.5 rounded px-1 text-[10px] font-semibold"
        >
          <FlaskConical className="size-2.5" />
          {t("practiceShort")}
        </span>
      ) : null}
    </span>
  );
}

/** One visible note above the rota board when any day shown has practice figures. */
export function PmsPracticeNote() {
  const t = useTranslations("pms.dayLine");
  return (
    <p className="text-warning flex items-center gap-1.5 text-xs font-semibold">
      <FlaskConical className="size-3.5 shrink-0" aria-hidden />
      {t("practiceNote")}
    </p>
  );
}
