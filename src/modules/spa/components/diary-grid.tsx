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
/** The compact diary: 96 px an hour, so half an hour is 48 px and a quarter is 24 px. */
const COMPACT_PX_PER_MINUTE = 1.6;
/** The height a short booking grows to when there is room under it: a full touch target. */
const COMPACT_TARGET = 44;
/** No booking is ever shorter than this (WCAG 2.2, 2.5.8). */
const COMPACT_MIN = 24;

/**
 * How tall each booking in one compact column is: its true length, but a short one grows to 44 px
 * or to the next booking, whichever comes first, and never below 24 px. Bookings that overlap in
 * time are drawn side by side, so they do not limit each other.
 */
export function compactHeights(
  boxes: { id: string; top: number; height: number }[],
  limit: number,
): Map<string, number> {
  return new Map(
    boxes.map((b) => {
      const after = boxes.filter((o) => o.id !== b.id && o.top >= b.top + b.height - 0.5);
      const room = Math.min(limit, ...after.map((o) => o.top)) - b.top;
      const grown = Math.max(b.height, Math.min(COMPACT_TARGET, room), COMPACT_MIN);
      return [b.id, Math.min(grown, Math.max(COMPACT_MIN, limit - b.top))];
    }),
  );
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
 * times kept in view, shows about seven hours at once on a desktop, gives short bookings as much
 * height as the next one allows (24 px at least), sets overlapping bookings side by side,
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
  const scale = compact ? COMPACT_PX_PER_MINUTE : PX_PER_MINUTE;
  // The compact diary has a little space after closing time, so a short last booking can grow too.
  const height = slotTop(dayEnd, dayStart, scale) + (compact ? COMPACT_TARGET - COMPACT_MIN : 0);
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
        compact
          ? "max-h-[60svh] scroll-pt-12 scroll-pl-16 overflow-auto md:max-h-[min(45rem,80svh)]"
          : "overflow-x-auto",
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
            {nowTop === null ? null : (
              <div className="bg-foreground absolute right-0 h-0.5 w-2" style={{ top: nowTop }} />
            )}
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
          const boxes = compact ? compactBoxes(col.appointments, dayStart, height) : [];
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
              {/* In its own box, as a list may only hold list items; behind the bookings, so it
                  never strikes through their words. */}
              {nowTop === null ? null : (
                <div aria-hidden className="relative h-0">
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

/**
 * Where a column's bookings sit in the compact diary, and where each really ends (`end`). One that
 * began before the first hour is cut to fit.
 */
function compactBoxes(appointments: DiaryAppointment[], dayStart: string, limit: number) {
  const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const real = appointments.map((a) => {
    const start = londonTime(a.starts_at);
    const hidden = Math.max(0, toMinutes(dayStart) - toMinutes(start));
    return {
      id: a.id,
      top: Math.min(slotTop(start, dayStart, COMPACT_PX_PER_MINUTE), limit - COMPACT_MIN),
      height: Math.max(0, lengthMinutes(a) - hidden) * COMPACT_PX_PER_MINUTE,
    };
  });
  const heights = compactHeights(real, limit);
  return real.map((b) => ({ ...b, height: heights.get(b.id)!, end: b.top + b.height }));
}

/**
 * One booking in the compact diary. It shows as many whole lines as fit, and a line that is too
 * long stops after a whole word. Whatever does not fit stays in the link's accessible name.
 */
function CompactBooking({
  t,
  a,
  box,
  lane,
  lanes,
  limit,
  href,
  treatment,
  room,
  showStatus,
  turnover,
}: {
  t: Awaited<ReturnType<typeof getTranslations<"spa.diary">>>;
  a: DiaryAppointment;
  box: { top: number; height: number; end: number };
  lane: number;
  lanes: number;
  limit: number;
  href: string;
  /** Null when the booking has no treatment yet. */
  treatment: string | null;
  /** Undefined: do not show rooms. Null: no room, or a room whose name could not be read. */
  room: string | null | undefined;
  showStatus: boolean;
  turnover: number;
}) {
  // 15 px lines inside a 2 px border, with 4 px padding when there is more than one.
  const lines = Math.max(1, Math.floor((box.height - 12) / 15));
  const faded = a.status === "cancelled" || a.status === "no_show";
  const live = a.status === "booked" || a.status === "checked_in";
  const what = treatment ?? t("needsMapping", { code: a.unmapped_code ?? "" });
  const where = room === undefined ? null : (room ?? (a.room_id ? null : t("noRoom")));
  const status = showStatus || faded ? t(`statusShort.${a.status}`) : null;
  const guest = a.guest_name ?? t("importedGuest");
  const bottom = box.top + box.height;
  // The room is ready this long after the real end, even when a short booking is drawn taller.
  const ready = Math.min(limit, box.end + turnover * COMPACT_PX_PER_MINUTE);
  // One line each until there is a line to spare; then a long one may wrap.
  const row = cn("block", lines < 5 && "h-[15px] overflow-hidden");
  const time = (
    <>
      <span
        className={cn("font-semibold tabular-nums", a.status === "cancelled" && "line-through")}
      >
        {londonTime(a.starts_at)}–{londonTime(a.ends_at)}
      </span>
      {a.clash ? <span className="text-danger font-semibold"> · {t("clash")}</span> : null}
    </>
  );
  return (
    <li
      className="absolute px-1"
      style={{
        top: box.top,
        height: box.height,
        left: `${(lane * 100) / lanes}%`,
        width: `${100 / lanes}%`,
      }}
    >
      {turnover > 0 && live && ready > bottom ? (
        <span
          aria-hidden
          className="absolute inset-x-1 rounded-b-lg border border-dashed border-[var(--area)] bg-[repeating-linear-gradient(135deg,var(--area)_0_2px,transparent_2px_8px)] opacity-60"
          style={{ top: box.height, height: ready - bottom }}
        />
      ) : null}
      <Link
        href={href}
        className={cn(
          "text-foreground relative flex h-full flex-col overflow-hidden rounded-lg border-2 bg-[var(--area-soft)] px-2 text-xs leading-[15px] focus-visible:outline-offset-[-3px]",
          lines === 1 ? "justify-center" : "py-1",
          a.source === "integration" ? "border-dashed" : "border-solid",
          a.clash ? "border-danger bg-danger-tint" : "border-[var(--area)]",
          faded && "text-muted-foreground",
          faded && !a.clash && "border-input bg-surface-muted",
        )}
      >
        <span className="block shrink-0 overflow-hidden break-words" style={{ height: lines * 15 }}>
          {lines === 1 ? (
            <>
              {time} {what}
            </>
          ) : (
            <>
              <span className={row}>
                {time}
                {status ? ` · ${status}` : null}
              </span>
              <span className={row}>
                {what}
                {lines < 4 && where ? <span className="inline-block"> · {where}</span> : null}
              </span>
              {lines >= 4 && where ? <span className={row}>{where}</span> : null}
              {lines >= 3 ? (
                <span className={cn(row, "text-muted-foreground")}>{guest}</span>
              ) : null}
            </>
          )}
        </span>
        {lines === 1 ? (
          <span className="sr-only">{[status, where].filter(Boolean).join(" · ")}</span>
        ) : null}
        {lines < 3 ? <span className="sr-only">{guest}</span> : null}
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
