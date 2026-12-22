import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import {
  chipIsCompact,
  chipShowsTreatment,
  diaryColumns,
  lengthMinutes,
  londonTime,
  slotTop,
  type DiaryAppointment,
} from "../diary";

const PX_PER_MINUTE = 1.2;

/**
 * The day view: one column per therapist or room, bookings placed by their London start time.
 * Imported bookings have a dashed edge; clashes are red; cancelled and no-show are grey,
 * and a cancelled time is struck through.
 * Every booking is a link with its time, guest and treatment in words, so the colours are
 * never the only cue. Turnover (the room being made ready) shows as a hatched block after a
 * live booking and is said in words inside the booking's link.
 */
export async function DiaryDay({
  base,
  appointments,
  by,
  therapists,
  rooms,
  treatmentName,
  dayStart,
  dayEnd,
  turnover,
  bookHref,
}: {
  base: string;
  appointments: DiaryAppointment[];
  by: "therapist" | "room";
  therapists: { id: string; name: string }[];
  rooms: { id: string; name: string }[];
  treatmentName: Map<string, string>;
  dayStart: string;
  dayEnd: string;
  /** Turnover minutes after each treatment (its own or the spa default). */
  turnover?: Map<string, number>;
  /** Link that opens the booking panel for a column's therapist or room. */
  bookHref?: (columnId: string) => string;
}) {
  const t = await getTranslations("spa.diary");
  const cols = diaryColumns(appointments, by, { therapists, rooms });
  const height = slotTop(dayEnd, dayStart, PX_PER_MINUTE);
  const startHour = Number(dayStart.slice(0, 2));
  const endHour = Number(dayEnd.slice(0, 2));
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);
  if (!cols.length) return null;
  return (
    <div
      className="area-spa header-area border-border bg-surface max-w-full overflow-x-auto rounded-2xl border"
      role="region"
      aria-label={t("gridLabel")}
      tabIndex={0}
    >
      <div className="flex min-w-max">
        <div className="border-border w-14 shrink-0 border-r" aria-hidden>
          <div className="h-10" />
          <div className="relative" style={{ height }}>
            {hours.map((h) => (
              <span
                key={h}
                className="text-muted-foreground absolute right-2 -translate-y-1/2 text-xs tabular-nums"
                style={{
                  top: slotTop(`${String(h).padStart(2, "0")}:00`, dayStart, PX_PER_MINUTE),
                }}
              >
                {String(h).padStart(2, "0")}:00
              </span>
            ))}
          </div>
        </div>
        {cols.map((col) => (
          <section
            key={col.id ?? "none"}
            className="border-border w-44 shrink-0 border-r last:border-r-0"
            aria-label={col.name ?? t("unassigned")}
          >
            <div className="border-border flex h-10 items-center justify-between gap-1 border-b px-2">
              <h2 className="truncate text-sm font-semibold">{col.name ?? t("unassigned")}</h2>
              {bookHref && col.id ? (
                <Link
                  href={bookHref(col.id)}
                  className="text-accent-text inline-flex h-10 shrink-0 items-center px-1 text-xs font-semibold"
                  aria-label={t("bookWith", { name: col.name ?? "" })}
                >
                  {t("book")}
                </Link>
              ) : null}
            </div>
            <ol className="relative" style={{ height }}>
              {col.appointments.map((a) => {
                const top = slotTop(londonTime(a.starts_at), dayStart, PX_PER_MINUTE);
                const h = Math.max(28, lengthMinutes(a) * PX_PER_MINUTE);
                const faded = a.status === "cancelled" || a.status === "no_show";
                const compact = chipIsCompact(lengthMinutes(a), PX_PER_MINUTE);
                const turn = !faded && a.treatment_id ? (turnover?.get(a.treatment_id) ?? 0) : 0;
                const endTop = slotTop(londonTime(a.ends_at), dayStart, PX_PER_MINUTE);
                return (
                  <li
                    key={a.id}
                    className="absolute inset-x-1"
                    style={{ top, height: Math.min(h, Math.max(28, height - top)) }}
                  >
                    {turn > 0 && endTop > top && endTop < height ? (
                      <span
                        aria-hidden
                        className="absolute inset-x-0 rounded-b-lg border border-dashed border-[var(--area)] bg-[repeating-linear-gradient(135deg,var(--area)_0_2px,transparent_2px_8px)] opacity-60"
                        style={{
                          top: endTop - top,
                          height: Math.min(turn * PX_PER_MINUTE, height - endTop),
                        }}
                      />
                    ) : null}
                    <Link
                      href={`${base}/appointments/${a.id}`}
                      className={cn(
                        "text-foreground flex h-full flex-col overflow-hidden rounded-lg border-2 bg-[var(--area-soft)] px-2 text-xs leading-tight",
                        compact ? "py-0" : "py-1",
                        a.source === "integration" ? "border-dashed" : "border-solid",
                        a.clash ? "border-danger bg-danger-tint" : "border-[var(--area)]",
                        // Quieter by colour, not opacity, so the words keep 4.5:1.
                        faded && "text-muted-foreground",
                        faded && !a.clash && "border-input bg-surface-muted",
                      )}
                    >
                      <span className={cn(compact && "flex min-w-0 gap-1.5")}>
                        <span
                          className={cn(
                            "shrink-0 font-semibold tabular-nums",
                            a.status === "cancelled" && "line-through",
                          )}
                        >
                          {londonTime(a.starts_at)}–{londonTime(a.ends_at)}
                        </span>
                        {compact ? (
                          <span className="truncate">{a.guest_name ?? t("importedGuest")}</span>
                        ) : null}
                      </span>
                      {compact ? null : (
                        <span className="truncate">{a.guest_name ?? t("importedGuest")}</span>
                      )}
                      <span
                        className={cn(
                          "text-muted-foreground truncate",
                          !chipShowsTreatment(lengthMinutes(a), PX_PER_MINUTE) && "sr-only",
                        )}
                      >
                        {a.treatment_id
                          ? (treatmentName.get(a.treatment_id) ?? "")
                          : t("needsMapping", { code: a.unmapped_code ?? "" })}
                      </span>
                      {a.clash ? (
                        <span className="text-danger font-semibold">{t("clash")}</span>
                      ) : null}
                      {faded ? (
                        <span className="text-muted-foreground">
                          {t(`statusShort.${a.status}`)}
                        </span>
                      ) : null}
                      {turn > 0 ? (
                        <span className="sr-only">{t("turnoverAfter", { minutes: turn })}</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

/** The key under the diary. */
export async function DiaryKey() {
  const t = await getTranslations("spa.diary");
  const items = [
    { cls: "border-[var(--area)] border-solid bg-[var(--area-soft)]", label: t("keyLocal") },
    { cls: "border-[var(--area)] border-dashed bg-[var(--area-soft)]", label: t("keyImported") },
    { cls: "border-danger border-solid bg-danger-tint", label: t("keyClash") },
    {
      cls: "border-input border-solid bg-surface-muted",
      label: t("keyCancelled"),
    },
    {
      cls: "border-[var(--area)] border-dashed bg-[repeating-linear-gradient(135deg,var(--area)_0_2px,transparent_2px_8px)] opacity-60",
      label: t("keyTurnover"),
    },
  ];
  return (
    <ul
      className="area-spa header-area text-muted-foreground flex flex-wrap gap-x-4 gap-y-2 text-sm"
      aria-label={t("key")}
    >
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span className={cn("inline-block size-4 rounded border-2", i.cls)} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
