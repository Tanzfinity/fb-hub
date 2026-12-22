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
/** The smallest booking in the compact diary: a full touch target. */
const COMPACT_MIN = 44;

/**
 * How tall a minute is in the compact diary: enough for the day's shortest booking to be a 44 px
 * target without covering the next one. Capped, so one 5-minute import does not stretch the day.
 */
export function compactScale(appointments: DiaryAppointment[]): number {
  const shortest = Math.min(60, ...appointments.map(lengthMinutes));
  return Math.min(3, Math.max(1.5, COMPACT_MIN / Math.max(1, shortest)));
}

/**
 * Side-by-side places for bookings that overlap on screen, so a clash never hides under another
 * booking: each booking's lane, and how many lanes the column needs.
 */
export function assignLanes(boxes: { id: string; top: number; height: number }[]) {
  const ends: number[] = [];
  const lane = new Map<string, number>();
  for (const b of [...boxes].sort((x, y) => x.top - y.top)) {
    const free = ends.findIndex((end) => end <= b.top + 0.5);
    const i = free === -1 ? ends.length : free;
    ends[i] = b.top + b.height;
    lane.set(b.id, i);
  }
  return { lane, count: Math.max(1, ends.length) };
}

/**
 * The day view: one column per therapist or room, bookings placed by their London start time.
 * Imported bookings have a dashed edge; clashes are red; cancelled and no-show are grey,
 * and a cancelled time is struck through.
 * Every booking is a link with its time, guest and treatment in words, so the colours are
 * never the only cue. Turnover (the room being made ready) shows as a hatched block after a
 * live booking and is said in words inside the booking's link.
 *
 * `compact` is the department home's version: it scrolls inside its own box with the names and
 * times kept in view, every booking is at least 44 px tall, overlapping bookings sit side by side,
 * and `showRoom` / `showStatus` write the room and the status on the booking. Without these
 * settings the diary page is unchanged.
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
  compact = false,
  showRoom = false,
  showStatus = false,
  headingLevel = 2,
  nowTime,
}: {
  base: string;
  appointments: DiaryAppointment[];
  by: "therapist" | "room";
  therapists: { id: string; name: string }[];
  rooms: { id: string; name: string }[];
  treatmentName: Map<string, string>;
  dayStart: string;
  dayEnd: string;
  /**
   * Turnover minutes after each treatment (its own or the spa default). The compact diary also
   * takes the minutes stored on one appointment, under the appointment's id.
   */
  turnover?: Map<string, number>;
  /** Link that opens the booking panel for a column's therapist or room. */
  bookHref?: (columnId: string) => string;
  compact?: boolean;
  /** Compact only: the room's name (from `rooms`) on each booking. */
  showRoom?: boolean;
  /** Compact only: the status in words on every booking, "Booked" included. */
  showStatus?: boolean;
  /** Level of the column headings, one under the heading above the diary. */
  headingLevel?: 2 | 3;
  /** Compact only: London "HH:MM" to mark with a line (and for the page to scroll to). */
  nowTime?: string;
}) {
  const t = await getTranslations("spa.diary");
  const cols = diaryColumns(appointments, by, { therapists, rooms });
  const scale = compact ? compactScale(appointments) : PX_PER_MINUTE;
  const height = slotTop(dayEnd, dayStart, scale);
  const nowTop =
    compact && nowTime && nowTime >= dayStart && nowTime < dayEnd
      ? slotTop(nowTime, dayStart, scale)
      : null;
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const startHour = Number(dayStart.slice(0, 2));
  const endHour = Number(dayEnd.slice(0, 2));
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);
  if (!cols.length) return null;
  return (
    <div
      className={cn(
        "area-spa header-area border-border bg-surface max-w-full rounded-2xl border",
        // Scroll padding keeps a booking reached by keyboard clear of the fixed names and times.
        compact ? "max-h-[32rem] scroll-pt-12 scroll-pl-16 overflow-auto" : "overflow-x-auto",
      )}
      role="region"
      aria-label={t("gridLabel")}
      tabIndex={0}
      data-now-top={nowTop === null ? undefined : Math.round(nowTop)}
      data-hour-height={nowTop === null ? undefined : Math.round(60 * scale)}
    >
      <div className="flex min-w-max">
        <div
          className={cn(
            "border-border w-14 shrink-0 border-r",
            compact && "bg-surface sticky left-0 z-20",
          )}
          aria-hidden
        >
          <div className={compact ? "bg-surface sticky top-0 z-10 h-11" : "h-10"} />
          <div className="relative" style={{ height }}>
            {hours.map((h) => (
              <span
                key={h}
                className={cn(
                  "text-muted-foreground absolute right-2 text-xs tabular-nums",
                  // The first label sits below the fixed row in the compact diary, not under it.
                  !(compact && h === startHour) && "-translate-y-1/2",
                )}
                style={{ top: slotTop(`${String(h).padStart(2, "0")}:00`, dayStart, scale) }}
              >
                {String(h % 24).padStart(2, "0")}:00
              </span>
            ))}
          </div>
        </div>
        {cols.map((col) => {
          const boxes = compact
            ? col.appointments.map((a) => compactBox(a, dayStart, height, scale))
            : [];
          const lanes = assignLanes(boxes);
          return (
            <section
              key={col.id ?? "none"}
              className={cn(
                "border-border shrink-0 border-r last:border-r-0",
                compact ? "min-w-52 flex-1" : "w-44",
              )}
              style={
                compact && lanes.count > 1 ? { minWidth: `${lanes.count * 13}rem` } : undefined
              }
              aria-label={col.name ?? t("unassigned")}
            >
              <div
                className={cn(
                  "border-border flex items-center justify-between gap-1 border-b px-2",
                  compact ? "bg-surface sticky top-0 z-10 h-11" : "h-10",
                )}
              >
                <Heading className="truncate text-sm font-semibold">
                  {col.name ?? t("unassigned")}
                </Heading>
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
              {/* The line sits in its own box: a list may only hold list items. */}
              {nowTop === null ? null : (
                <div aria-hidden className="relative z-[5] h-0">
                  <div
                    className="bg-foreground pointer-events-none absolute inset-x-0 h-0.5"
                    style={{ top: nowTop }}
                  />
                </div>
              )}
              <ol className="relative" style={{ height }}>
                {col.appointments.map((a, i) => {
                  if (compact)
                    return (
                      <CompactBooking
                        key={a.id}
                        t={t}
                        a={a}
                        box={boxes[i]}
                        lane={lanes.lane.get(a.id) ?? 0}
                        lanes={lanes.count}
                        limit={height}
                        scale={scale}
                        href={`${base}/appointments/${a.id}`}
                        treatment={
                          a.treatment_id ? (treatmentName.get(a.treatment_id) ?? "") : null
                        }
                        room={
                          showRoom
                            ? a.room_id
                              ? (roomName.get(a.room_id) ?? null)
                              : null
                            : undefined
                        }
                        showStatus={showStatus}
                        turnover={turnover?.get(a.id) ?? turnover?.get(a.treatment_id ?? "") ?? 0}
                      />
                    );
                  const top = slotTop(londonTime(a.starts_at), dayStart, PX_PER_MINUTE);
                  const h = Math.max(28, lengthMinutes(a) * PX_PER_MINUTE);
                  const faded = a.status === "cancelled" || a.status === "no_show";
                  const short = chipIsCompact(lengthMinutes(a), PX_PER_MINUTE);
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
                          short ? "py-0" : "py-1",
                          a.source === "integration" ? "border-dashed" : "border-solid",
                          a.clash ? "border-danger bg-danger-tint" : "border-[var(--area)]",
                          // Quieter by colour, not opacity, so the words keep 4.5:1.
                          faded && "text-muted-foreground",
                          faded && !a.clash && "border-input bg-surface-muted",
                        )}
                      >
                        <span className={cn(short && "flex min-w-0 gap-1.5")}>
                          <span
                            className={cn(
                              "shrink-0 font-semibold tabular-nums",
                              a.status === "cancelled" && "line-through",
                            )}
                          >
                            {londonTime(a.starts_at)}–{londonTime(a.ends_at)}
                          </span>
                          {short ? (
                            <span className="truncate">{a.guest_name ?? t("importedGuest")}</span>
                          ) : null}
                        </span>
                        {short ? null : (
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
          );
        })}
      </div>
    </div>
  );
}

/** Where a booking sits in the compact diary; one that began before the first hour is cut to fit. */
function compactBox(a: DiaryAppointment, dayStart: string, height: number, scale: number) {
  const top = slotTop(londonTime(a.starts_at), dayStart, scale);
  const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const hidden = Math.max(0, toMinutes(dayStart) - toMinutes(londonTime(a.starts_at)));
  const h = Math.max(COMPACT_MIN, (lengthMinutes(a) - hidden) * scale);
  return { id: a.id, top: Math.min(top, Math.max(0, height - COMPACT_MIN)), height: h };
}

/** One booking in the compact diary: as many lines as fit, the rest kept for screen readers. */
function CompactBooking({
  t,
  a,
  box,
  lane,
  lanes,
  limit,
  scale,
  href,
  treatment,
  room,
  showStatus,
  turnover,
}: {
  t: Awaited<ReturnType<typeof getTranslations<"spa.diary">>>;
  a: DiaryAppointment;
  box: { top: number; height: number };
  lane: number;
  lanes: number;
  limit: number;
  scale: number;
  href: string;
  /** Null when the booking has no treatment yet. */
  treatment: string | null;
  /** Undefined: do not show rooms. Null: no room, or a room whose name could not be read. */
  room: string | null | undefined;
  showStatus: boolean;
  turnover: number;
}) {
  const height = Math.min(box.height, Math.max(COMPACT_MIN, limit - box.top));
  // 15 px lines inside a 2 px border and 4 px padding.
  const lines = Math.floor((height - 12) / 15);
  const faded = a.status === "cancelled" || a.status === "no_show";
  const live = a.status === "booked" || a.status === "checked_in";
  const what = treatment ?? t("needsMapping", { code: a.unmapped_code ?? "" });
  const where = room === undefined ? null : (room ?? (a.room_id ? null : t("noRoom")));
  const status = showStatus || faded ? t(`statusShort.${a.status}`) : null;
  const guest = a.guest_name ?? t("importedGuest");
  const bottom = box.top + height;
  return (
    <li
      className="absolute px-1"
      style={{
        top: box.top,
        height,
        left: `${(lane * 100) / lanes}%`,
        width: `${100 / lanes}%`,
      }}
    >
      {turnover > 0 && live && bottom < limit ? (
        <span
          aria-hidden
          className="absolute inset-x-1 rounded-b-lg border border-dashed border-[var(--area)] bg-[repeating-linear-gradient(135deg,var(--area)_0_2px,transparent_2px_8px)] opacity-60"
          style={{ top: height, height: Math.min(turnover * scale, limit - bottom) }}
        />
      ) : null}
      <Link
        href={href}
        className={cn(
          "text-foreground relative flex h-full flex-col overflow-hidden rounded-lg border-2 bg-[var(--area-soft)] px-2 py-1 text-xs leading-[15px] focus-visible:outline-offset-[-3px]",
          a.source === "integration" ? "border-dashed" : "border-solid",
          a.clash ? "border-danger bg-danger-tint" : "border-[var(--area)]",
          faded && "text-muted-foreground",
          faded && !a.clash && "border-input bg-surface-muted",
        )}
      >
        {/* A clash adds a word: let the line wrap when there is room, so the status is not cut. */}
        <span className={lines >= 5 ? "break-words" : "truncate"}>
          <span
            className={cn("font-semibold tabular-nums", a.status === "cancelled" && "line-through")}
          >
            {londonTime(a.starts_at)}–{londonTime(a.ends_at)}
          </span>
          {a.clash ? <span className="text-danger font-semibold"> · {t("clash")}</span> : null}
          {status ? ` · ${status}` : null}
        </span>
        <span className="truncate">
          {what}
          {lines < 4 && where ? ` · ${where}` : null}
        </span>
        {lines >= 4 && where ? <span className="truncate">{where}</span> : null}
        <span className={cn("text-muted-foreground truncate", lines < 3 && "sr-only")}>
          {guest}
        </span>
        {turnover > 0 && live ? (
          <span className="sr-only">{t("turnoverAfter", { minutes: turnover })}</span>
        ) : null}
      </Link>
    </li>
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
