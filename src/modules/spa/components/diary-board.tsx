"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Ellipsis, Move, Undo2, X } from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/core/action-result";
import { formatClock } from "@/core/time";
import { cn } from "@/lib/utils";
import { moveGroupAction } from "../diary-actions";
import {
  applyMove,
  areaProblem,
  assignLanes,
  blockEdges,
  blockTimes,
  bookingTone,
  canMove,
  CARD_MIN,
  CARD_TARGET,
  closedBands,
  compactHeights,
  coveredBlocks,
  dayMinutes,
  diaryCards,
  diaryColumns,
  dropPlace,
  hhmm,
  isSharedRoom,
  keepNotes,
  lengthMinutes,
  londonSlotIso,
  moveGroup,
  placeOf,
  placesUsed,
  PX_PER_MINUTE,
  samePlace,
  seenGroup,
  startsOn,
  STEP_MINUTES,
  undoState,
  type DiaryAppointment,
  type DiaryBlock,
  type DiaryCard,
  type DiaryColumn,
  type DiaryMove,
  type DiaryPerson,
  type DiaryRoom,
  type DiaryTreatment,
  type SavedMove,
} from "../diary";
import { BLOCK_CLASS, CLOSED_CLASS, TONE_BLOCK, TONE_CLASS, TURNOVER_CLASS } from "./booking-tone";
import { useDiaryDrag, type DropSpot } from "./diary-drag";
import {
  BlockDialog,
  ManyDialog,
  MoveDialog,
  SlotMenu,
  UnblockDialog,
  type SlotChoice,
} from "./diary-dialogs";

export type DiaryBoardProps = {
  orgSlug: string;
  /** /app/{slug}/spa */
  base: string;
  locationId: string;
  /** The London day shown, "YYYY-MM-DD". */
  day: string;
  by: "therapist" | "room";
  /** `panel` is the department dashboard's: a shorter box. Nothing else differs. */
  variant?: "page" | "panel";
  appointments: DiaryAppointment[];
  blocks: DiaryBlock[];
  /** The therapists with a column, and everyone a booking can be moved to (not those `gone`). */
  therapists: DiaryPerson[];
  people?: DiaryPerson[];
  rooms: DiaryRoom[];
  /** Archived ones too, for the names of older bookings. */
  treatments: DiaryTreatment[];
  openHours: { opens: string; closes: string }[] | null;
  closed: boolean;
  dayStart: string;
  dayEnd: string;
  /** London "HH:MM" to mark with a line, when the day shown is today. */
  nowTime?: string;
  /** Level of the column headings, one under the heading above the diary. */
  headingLevel?: 2 | 3;
  can: { book: boolean; block: boolean; manage: boolean };
};

/** A move shown before the database has answered, over the booking as it was read (`from`). */
type Shown = { id: string; from: DiaryMove; to: DiaryMove; settled: boolean };
type Note = {
  id: number;
  /** The booking it is about: the focus goes there when the message is dismissed. */
  about: string;
  tone: "info" | "danger";
  text: string;
  /** The move that Undo takes back, and where it takes the booking. */
  undo?: SavedMove & { back: DiaryMove };
};
type Open =
  | {
      kind: "menu";
      column: Pick<DiaryColumn, "kind" | "id" | "name">;
      start: number | null;
      x: number;
      y: number;
    }
  | {
      kind: "block" | "many";
      column: Pick<DiaryColumn, "kind" | "id" | "name">;
      start: number | null;
    }
  | { kind: "move"; card: DiaryCard }
  | { kind: "unblock" | "editBlock"; block: DiaryBlock; name: string };

/**
 * The spa diary for one day: a column per therapist or room, bookings in their status colour with
 * the status in words, blocked and closed time, and places used in a shared room. The full diary
 * page and the department dashboard both show this one board.
 *
 * It arrives as finished HTML and then becomes interactive. A booking made here can be dragged,
 * or moved with its Move button; either way the database decides, the move shows straight away,
 * and a refused one goes back with the reason. Nothing here is a permission check: the actions
 * and the database make those.
 */
export function DiaryBoard({
  orgSlug,
  base,
  locationId,
  day,
  by,
  variant = "page",
  appointments,
  blocks,
  therapists,
  people = therapists,
  rooms,
  treatments,
  openHours,
  closed,
  dayStart,
  dayEnd,
  nowTime,
  headingLevel = 2,
  can,
}: DiaryBoardProps) {
  const t = useTranslations("spa.board");
  const td = useTranslations("spa.diary");
  const router = useRouter();
  const [shown, setShown] = useState<Shown[]>([]);
  const [saving, setSaving] = useState<string[]>([]);
  const savingRef = useRef(new Set<string>());
  const [notes, setNotes] = useState<Note[]>([]);
  const noteId = useRef(0);
  const say = (note: Omit<Note, "id">) => {
    const next = { ...note, id: ++noteId.current };
    setNotes((list) => keepNotes(list, next));
  };
  const [open, setOpen] = useState<Open | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const notesRef = useRef<HTMLDivElement>(null);
  /** What opened the menu or dialog, which takes the focus back; null after a click on a time. */
  const opener = useRef<HTMLElement | null>(null);
  /** Where the focus goes once the next change is drawn, so it is never lost with what had it. */
  const focusNext = useRef<{ find: () => HTMLElement | null | undefined; still?: boolean } | null>(
    null,
  );
  /** The booking or block just changed: reading the diary again may draw it in another column. */
  const focusAfterRead = useRef<(() => HTMLElement | null | undefined) | null>(null);
  const bookingLink = (id: string) =>
    boxRef.current?.querySelector<HTMLElement>(`[data-booking="${id}"]`);
  const show = (next: Open, from: HTMLElement | null) => {
    opener.current = from;
    setOpen(next);
  };
  const shut = (find = () => opener.current) => {
    focusNext.current = { find };
    setOpen(null);
  };

  // A move stops being "shown" once the diary has been read again and the booking has left the
  // place it was read in. Until then the shown move covers the older reading.
  const covers = (s: Shown) => {
    const a = appointments.find((x) => x.id === s.id);
    return Boolean(a && samePlace(placeOf(a), s.from));
  };
  const over = shown.filter((s) => s.settled && !covers(s));
  if (over.length) setShown(shown.filter((s) => !over.includes(s)));
  const current = shown
    .filter(covers)
    .reduce((list, s) => applyMove(list, s.id, s.to), appointments);

  const from = toMinutes(dayStart);
  const to = toMinutes(dayEnd);
  // A little space after closing time, so a short last booking can grow to a full touch target.
  const height = (to - from) * PX_PER_MINUTE + CARD_TARGET - CARD_MIN;
  const topOf = (minutes: number) => Math.max(0, Math.min(to, minutes) - from) * PX_PER_MINUTE;
  const bands = useMemo(
    () => closedBands(openHours, closed, from, to),
    [openHours, closed, from, to],
  );
  const columns = diaryColumns(current, by, { therapists, rooms, treatments });
  const roomOf = (id: string | null) => rooms.find((r) => r.id === id);
  const treatmentOf = (id: string | null) => treatments.find((x) => x.id === id);
  const columnName = (c: Pick<DiaryColumn, "id" | "name">) => c.name ?? td("unassigned");

  const guestName = (a: DiaryAppointment) => a.guest_name ?? td("importedGuest");
  const cardName = (c: DiaryCard) =>
    c.guests > 1 ? t("guests", { name: guestName(c.lead), n: c.guests }) : guestName(c.lead);
  /** The guest, and how many move with them. */
  const groupName = (a: DiaryAppointment, n = moveGroup(current, a.id).length) =>
    n > 1 ? t("guests", { name: guestName(a), n }) : guestName(a);
  /** "Nadia" or "Thermal suite": where a booking is, as its column says it. */
  const placeName = (m: DiaryMove) =>
    (by === "therapist" && m.therapistId
      ? people.find((p) => p.id === m.therapistId)?.name
      : roomOf(m.roomId)?.name) ?? td("unassigned");

  async function move(a: DiaryAppointment, target: DiaryMove, undoing = false) {
    const back = placeOf(a);
    if (savingRef.current.has(a.booking_id) || samePlace(back, target)) return;
    const name = groupName(a);
    const seen = seenGroup(current, a);
    const follow = focusNext.current !== null;
    const ids = moveGroup(current, a.id).map((x) => x.id);
    const read = appointments.find((x) => x.id === a.id);
    if (!read) return;
    // An earlier move that the diary has not been read again since: a refusal goes back to it.
    const earlier = shown.find((x) => x.id === a.id && covers(x));
    const entry: Shown = { id: a.id, from: placeOf(read), to: target, settled: false };
    savingRef.current.add(a.booking_id);
    setSaving([...savingRef.current]);
    setNotes((list) => keepNotes(list));
    setShown((s) => [...s.filter((x) => x.id !== a.id), entry]);
    let result: ActionResult | null = null;
    if (target.roomId) {
      try {
        result = await moveGroupAction({
          orgSlug,
          appointmentId: a.id,
          therapistId: target.therapistId,
          roomId: target.roomId,
          startsAt: target.startsAt,
          seen,
        });
      } catch {
        // No answer: the move may or may not have been saved. Said below.
      }
    }
    savingRef.current.delete(a.booking_id);
    setSaving([...savingRef.current]);
    if (result?.status === "success") {
      setShown((s) => s.map((x) => (x === entry ? { ...x, settled: true } : x)));
      // Nothing moved: somebody else had already put it there.
      const moved = (result.data as { moved?: number } | undefined)?.moved;
      if (moved === 0) return;
      say({
        about: a.id,
        tone: "info",
        text: t(undoing ? "movedBack" : "moved", {
          name: groupName(a, moved),
          time: formatClock(target.startsAt),
          place: placeName(target),
        }),
        undo: undoing ? undefined : { id: a.id, ids, put: target, back },
      });
      return;
    }
    setShown((s) => s.flatMap((x) => (x !== entry ? [x] : earlier ? [earlier] : [])));
    // Back in its old column it is drawn anew, so a focus that followed it is given again, unless
    // it has gone somewhere else meanwhile.
    const at = document.activeElement;
    if (follow && (at === document.body || at === bookingLink(a.id))) {
      focusNext.current = { find: () => bookingLink(a.id) };
      focusAfterRead.current = () => bookingLink(a.id);
    }
    say({
      about: a.id,
      tone: "danger",
      text: result
        ? t(undoing ? "undoRefused" : "refused", { name, reason: result.message ?? "" })
        : t("lost", { name }),
    });
    // The refusal may be about something newer than this screen: a booking or a block just added.
    // Not without an answer: with no connection, reading again would replace the whole page with
    // the browser's own error.
    if (result) router.refresh();
  }

  /** Where a drop would put a booking, or the words for why it may not go there. */
  const check = (a: DiaryAppointment, { column, start }: DropSpot) => {
    const col = columns[column];
    const place = col ? dropPlace(a, col, by, treatments) : { problem: "notAColumn" as const };
    if ("problem" in place) return { problem: t(`problem.${place.problem}`) };
    if (!place.roomId) return { problem: t("problem.noRoom") };
    // The same time is the same instant, also in the hour that comes twice in October.
    const startsAt =
      start === dayMinutes(a.starts_at, day) ? a.starts_at : londonSlotIso(day, start);
    if (!startsAt) return { problem: t("problem.noSuchTime") };
    const area = areaProblem(place, start, lengthMinutes(a), day, blocks, bands);
    if (area) return { problem: t(`problem.${area}`) };
    return { target: { ...place, startsAt } };
  };
  const drag = useDiaryDrag({
    enabled: can.book,
    boxRef,
    ghostRef,
    day,
    from,
    to,
    describe: (a, spot) => {
      const { problem } = check(a, spot);
      const time = `${hhmm(spot.start)}–${hhmm(spot.start + lengthMinutes(a))}`;
      const name = columns[spot.column] ? columnName(columns[spot.column]) : "";
      return { text: `${time} · ${problem ?? name}`, allowed: !problem };
    },
    onDrop: (a, spot) => {
      // Put down where it was picked up: nothing to do, even if that time is now closed.
      const now = columns[spot.column]?.appointments.some((x) => x.id === a.id);
      if (now && spot.start === dayMinutes(a.starts_at, day)) return;
      const { target, problem } = check(a, spot);
      if (target) void move(a, target);
      else
        say({
          about: a.id,
          tone: "danger",
          text: t("refused", { name: groupName(a), reason: problem }),
        });
    },
  });

  // The whole day opens an hour before now, inside its own box: the page does not move.
  const nowMinutes = nowTime ? toMinutes(nowTime) : null;
  const nowTop =
    nowMinutes !== null && nowMinutes >= from && nowMinutes < to ? topOf(nowMinutes) : null;
  const firstNow = useRef(nowTop);
  useEffect(() => {
    if (boxRef.current && firstNow.current !== null)
      boxRef.current.scrollTop = Math.max(0, firstNow.current - 60 * PX_PER_MINUTE);
  }, []);
  useEffect(() => {
    if (!focusNext.current || open) return;
    const { find, still } = focusNext.current;
    focusNext.current = null;
    const el = find();
    if (el?.isConnected) el.focus({ preventScroll: still });
    else boxRef.current?.focus({ preventScroll: true });
  });

  useEffect(() => {
    const find = focusAfterRead.current;
    if (!find) return;
    focusAfterRead.current = null;
    if (document.activeElement === document.body) (find() ?? boxRef.current)?.focus();
  }, [appointments, blocks]);

  if (!columns.length) return null;
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const hours = Array.from({ length: Math.floor((to - from) / 60) + 1 }, (_, i) => from + i * 60);
  const liveRooms = rooms.filter((r) => !r.gone);
  const livePeople = people.filter((p) => !p.gone);
  const bookHref = (column: Pick<DiaryColumn, "kind" | "id">, start: number | null) =>
    `${base}/diary?${new URLSearchParams({
      date: day,
      view: "day",
      by,
      ...(column.id ? { [column.kind === "room" ? "room" : "therapist"]: column.id } : {}),
      ...(start === null ? {} : { start: hhmm(start) }),
    })}#spa-book`;
  const choices = (column: Pick<DiaryColumn, "kind" | "id" | "gone">): SlotChoice[] => {
    if (!column.id || column.gone) return [];
    const room = column.kind === "room" ? roomOf(column.id) : undefined;
    return [
      ...(can.book ? (["book"] as const) : []),
      ...(can.block ? (["block"] as const) : []),
      ...(can.book && room?.kind === "thermal" ? (["many"] as const) : []),
    ];
  };
  // Blocked time with no column of its own in this view, or under a booking where nothing can
  // reach it: said in words under the diary.
  const covered = coveredBlocks(blocks, columns);
  const columnIds = new Set(columns.map((c) => c.id));
  const blockName = (b: DiaryBlock) =>
    (b.room_id
      ? (roomOf(b.room_id)?.name ?? t("roomUnknown"))
      : people.find((p) => p.id === b.therapist_id)?.name) ?? t("nameUnknown");
  const elsewhere = blocks.filter(
    (b) => covered.has(b.id) || !columnIds.has(b.room_id ?? b.therapist_id),
  );
  const timesOf = (b: DiaryBlock) => blockTimes(b, day, t);
  // One that began the evening before is moved from the day it is on.
  const mayMove = (a: DiaryAppointment) => can.book && canMove(a) && startsOn(a, day);
  const movable = current.some(mayMove);

  return (
    <div className="flex flex-col gap-2">
      <p
        className={cn(
          "text-muted-foreground text-sm",
          // On a phone's home page the calendar comes first and the instructions follow it.
          variant === "panel" && "max-md:order-last",
        )}
      >
        {[
          closed || openHours?.length === 0
            ? t("closedDay")
            : (openHours ?? []).map((h) => t("open", { from: h.opens, to: h.closes })).join(" "),
          movable ? t("hint") : null,
          can.book || can.block ? t("hintSlot") : null,
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
      <div
        ref={boxRef}
        className={cn(
          // Scroll padding keeps a booking reached by keyboard clear of the fixed names and times.
          "border-border bg-surface isolate max-w-full scroll-pt-12 scroll-pl-16 overflow-auto rounded-2xl border",
          variant === "panel" ? "max-h-[60svh] md:max-h-[min(45rem,80svh)]" : "max-h-[80svh]",
        )}
        role="region"
        aria-label={td("gridLabel")}
        tabIndex={0}
        data-now-top={nowTop === null ? undefined : Math.round(nowTop)}
        data-hour-height={nowTop === null ? undefined : 60 * PX_PER_MINUTE}
        onClickCapture={(e) => {
          if (!drag.isDragClick()) return;
          e.preventDefault();
          e.stopPropagation();
        }}
        onDragStart={(e) => e.preventDefault()}
      >
        <div className="relative flex min-w-max">
          <div
            className="border-border bg-surface sticky left-0 z-30 w-14 shrink-0 border-r"
            aria-hidden
          >
            <div className="bg-surface sticky top-0 z-10 h-11" />
            <div className="relative" style={{ height }}>
              {hours.map((h) => (
                <span
                  key={h}
                  className={cn(
                    "text-muted-foreground absolute right-2 text-xs tabular-nums",
                    // The first label sits below the fixed row, not under it.
                    h !== from && "-translate-y-1/2",
                  )}
                  style={{ top: topOf(h) }}
                >
                  {hhmm(h % 1440)}
                </span>
              ))}
              {nowTop === null ? null : (
                <div className="bg-foreground absolute right-0 h-0.5 w-2" style={{ top: nowTop }} />
              )}
            </div>
          </div>
          {columns.map((column, index) => {
            const room = column.kind === "room" ? roomOf(column.id) : undefined;
            const periods = room && isSharedRoom(room) ? placesUsed(current, room.id, day) : [];
            const name = columnName(column);
            const mine = blocks.filter(
              (b) => column.id && (b.room_id ?? b.therapist_id) === column.id,
            );
            const more = choices(column);
            return (
              <Column
                key={`${column.kind}:${column.id}`}
                strip={periods.length > 0}
                cards={diaryCards(column.appointments)}
                day={day}
                from={from}
                height={height}
              >
                {(boxes, minWidth) => (
                  <section
                    data-column={index}
                    className="border-border flex-1 shrink-0 border-r last:border-r-0"
                    style={{ minWidth: `${minWidth}rem` }}
                    aria-label={name}
                  >
                    <div className="border-border bg-surface sticky top-0 z-20 flex h-11 items-center gap-1 border-b px-2">
                      <Heading className="min-w-0 truncate text-sm font-semibold">{name}</Heading>
                      {room && isSharedRoom(room) ? (
                        <span className="text-muted-foreground shrink-0 text-xs">
                          {t("places", { n: room.capacity })}
                        </span>
                      ) : null}
                      <span className="ml-auto flex shrink-0 items-center">
                        {more.includes("book") ? (
                          <Link
                            href={bookHref(column, null)}
                            className="text-accent-text inline-flex h-10 items-center justify-center px-1 text-xs font-semibold pointer-coarse:h-11 pointer-coarse:min-w-11"
                            aria-label={td("bookWith", { name })}
                          >
                            {td("book")}
                          </Link>
                        ) : null}
                        {more.some((c) => c !== "book") ? (
                          <button
                            type="button"
                            aria-label={t("more", { name })}
                            aria-haspopup="dialog"
                            data-more={column.id}
                            className="text-accent-text hover:bg-surface-muted inline-flex size-10 items-center justify-center rounded-full pointer-coarse:size-11"
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              show(
                                { kind: "menu", column, start: null, x: r.left, y: r.bottom },
                                e.currentTarget,
                              );
                            }}
                          >
                            <Ellipsis className="size-4" aria-hidden />
                          </button>
                        ) : null}
                      </span>
                    </div>
                    <div
                      data-track
                      className={cn("relative", more.length > 0 && "cursor-pointer")}
                      style={{ height }}
                      // A shortcut for a pointer: the same choices are buttons in the heading.
                      onClick={(e) => {
                        if (!more.length || (e.target as HTMLElement).closest("a, button")) return;
                        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                        const minutes = from + y / PX_PER_MINUTE;
                        const start = Math.floor(minutes / STEP_MINUTES) * STEP_MINUTES;
                        if (start >= to) return;
                        show({ kind: "menu", column, start, x: e.clientX, y: e.clientY }, null);
                      }}
                    >
                      <HourLines hours={hours} topOf={topOf} />
                      {bands.map(([a, b]) => (
                        <div
                          key={a}
                          aria-hidden
                          className={cn(
                            CLOSED_CLASS,
                            "text-muted-foreground absolute inset-x-0 overflow-hidden px-2 text-xs",
                          )}
                          style={{ top: topOf(a), height: topOf(b) - topOf(a) }}
                        >
                          {b - a >= STEP_MINUTES ? t("closed") : null}
                        </div>
                      ))}
                      {nowTop === null ? null : (
                        <div
                          aria-hidden
                          className="bg-foreground pointer-events-none absolute inset-x-0 h-0.5"
                          style={{ top: nowTop }}
                        />
                      )}
                      {mine.length ? (
                        <ul>
                          {mine.map((b) => (
                            <Block
                              key={b.id}
                              block={b}
                              top={topOf(dayMinutes(b.starts_at, day))}
                              bottom={topOf(dayMinutes(b.ends_at, day))}
                              limit={topOf(to)}
                              edges={blockEdges(b, day)}
                              times={timesOf(b)}
                              name={name}
                              onOpen={
                                can.block
                                  ? (e) =>
                                      show({ kind: "unblock", block: b, name }, e.currentTarget)
                                  : undefined
                              }
                            />
                          ))}
                        </ul>
                      ) : null}
                      {room && periods.length ? (
                        <ul aria-label={t("placesLabel", { room: room.name })}>
                          {periods.map((p) => (
                            <Places
                              key={p.from}
                              top={topOf(p.from)}
                              bottom={topOf(p.to)}
                              from={hhmm(p.from)}
                              to={hhmm(p.to)}
                              used={p.used}
                              of={room.capacity}
                            />
                          ))}
                        </ul>
                      ) : null}
                      <ol
                        // The list lies over the blocked time: only the bookings themselves take the pointer.
                        className="pointer-events-none absolute inset-y-0 right-0"
                        style={{ left: periods.length ? `${STRIP_REM}rem` : 0 }}
                      >
                        {boxes.map(({ card, ...box }) => (
                          <Card
                            key={card.lead.id}
                            card={card}
                            box={box}
                            limit={height}
                            href={`${base}/appointments/${card.lead.id}`}
                            name={cardName(card)}
                            treatment={
                              card.lead.treatment_id
                                ? (treatmentOf(card.lead.treatment_id)?.name ??
                                  t("treatmentUnknown"))
                                : td("needsMapping", { code: card.lead.unmapped_code ?? "" })
                            }
                            where={
                              column.kind === "room"
                                ? card.lead.therapist_id
                                  ? (people.find((p) => p.id === card.lead.therapist_id)?.name ??
                                    t("nameUnknown"))
                                  : null
                                : card.lead.room_id
                                  ? (roomOf(card.lead.room_id)?.name ?? t("roomUnknown"))
                                  : td("noRoom")
                            }
                            saving={saving.includes(card.lead.booking_id)}
                            movable={mayMove(card.lead)}
                            onPickUp={(e) => drag.pickUp(e, card.lead)}
                            onMove={(e) => show({ kind: "move", card }, e.currentTarget)}
                          />
                        ))}
                      </ol>
                    </div>
                  </section>
                )}
              </Column>
            );
          })}
          <div
            ref={ghostRef}
            hidden
            aria-hidden
            className="border-primary bg-surface text-foreground data-[allowed=false]:border-danger data-[allowed=false]:bg-danger-tint data-[allowed=false]:text-danger pointer-events-none absolute top-0 left-0 z-10 overflow-hidden rounded-sm border-2 border-dashed px-2 py-1 text-xs font-semibold shadow-lg"
          />
        </div>
      </div>
      {elsewhere.length ? (
        <div className="text-sm">
          <p className="font-semibold">{t("alsoBlocked")}</p>
          <ul className="text-muted-foreground flex flex-wrap items-center gap-x-6">
            {elsewhere.map((b) => {
              const line = { name: blockName(b), ...timesOf(b) };
              const text = b.reason
                ? t("blockLineReason", { ...line, reason: b.reason })
                : t("blockLine", line);
              return (
                <li key={b.id}>
                  {can.block ? (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="min-h-11 text-left underline sm:min-h-8"
                      onClick={(e) =>
                        show({ kind: "unblock", block: b, name: line.name }, e.currentTarget)
                      }
                    >
                      {text}
                    </button>
                  ) : (
                    text
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {/* Always in the page, so what appears in it is announced. */}
      <div
        ref={notesRef}
        aria-live="polite"
        className="sticky bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-30 flex max-h-[40svh] flex-col gap-2 overflow-y-auto md:bottom-3"
      >
        {notes.map((note) => {
          const undo = note.undo && { ...note.undo, state: undoState(current, note.undo) };
          return (
            <div
              key={note.id}
              data-note={note.tone}
              className={cn(
                "bg-surface flex shrink-0 items-start gap-2 rounded-[14px] border p-3 text-sm shadow-sm",
                note.tone === "danger" ? "border-danger text-danger" : "border-border",
              )}
            >
              {/* Undo may go under the words on a phone; Dismiss keeps its corner. */}
              <div className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-48 break-words">
                  <p className="font-semibold">{note.text}</p>
                  {undo && undo.state !== "ok" ? (
                    <p className="text-muted-foreground">{t(`noUndo.${undo.state}`)}</p>
                  ) : null}
                </div>
                {undo?.state === "ok" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const a = current.find((x) => x.id === undo.id);
                      if (!a) return;
                      focusNext.current = { find: () => bookingLink(a.id) };
                      void move(a, undo.back, true);
                    }}
                  >
                    <Undo2 aria-hidden />
                    {t("undo")}
                  </Button>
                ) : null}
              </div>
              <Button
                size="icon"
                data-dismiss
                variant="ghost"
                aria-label={t("dismiss")}
                onClick={(e) => {
                  focusNext.current = {
                    find: () =>
                      notesRef.current?.querySelector<HTMLElement>("[data-dismiss]") ??
                      bookingLink(note.about),
                    // A mouse has no use for the diary jumping to the booking.
                    still: e.detail > 0,
                  };
                  setNotes((list) => list.filter((n) => n.id !== note.id));
                }}
              >
                <X aria-hidden />
              </Button>
            </div>
          );
        })}
      </div>

      {open?.kind === "menu" ? (
        <SlotMenu
          title={
            open.start === null
              ? columnName(open.column)
              : t("menuTitle", { time: hhmm(open.start), name: columnName(open.column) })
          }
          at={open}
          choices={choices(open.column)}
          bookHref={bookHref(open.column, open.start)}
          onChoose={(kind) => setOpen({ kind, column: open.column, start: open.start })}
          onClose={(restore) => (restore ? shut() : setOpen(null))}
        />
      ) : null}
      {open?.kind === "block" ? (
        <BlockDialog
          orgSlug={orgSlug}
          locationId={locationId}
          date={day}
          rooms={liveRooms}
          therapists={livePeople}
          prefill={{
            roomIds: open.column.kind === "room" && open.column.id ? [open.column.id] : [],
            therapistIds:
              open.column.kind === "therapist" && open.column.id ? [open.column.id] : [],
            ...(open.start === null
              ? {}
              : {
                  from: hhmm(open.start),
                  to: hhmm((open.start + 60) % 1440),
                  nextDay: open.start + 60 > 1440,
                }),
          }}
          onClose={() => shut()}
        />
      ) : null}
      {open?.kind === "many" ? (
        <ManyDialog
          orgSlug={orgSlug}
          locationId={locationId}
          date={day}
          rooms={liveRooms}
          treatments={treatments}
          canManage={can.manage}
          prefill={{
            roomId: open.column.id ?? undefined,
            start: open.start === null ? undefined : hhmm(open.start),
          }}
          onClose={() => shut()}
        />
      ) : null}
      {open?.kind === "unblock" ? (
        <UnblockDialog
          orgSlug={orgSlug}
          block={open.block}
          label={t("blockLabel", { name: open.name, ...timesOf(open.block) })}
          onClose={() => shut()}
          // The same opener takes the focus back when that dialog closes.
          onEdit={() => setOpen({ ...open, kind: "editBlock" })}
          onStale={() => router.refresh()}
          // The block is gone, and what opened this with it: its column's button is next to it.
          onRemoved={() => {
            const id = open.block.room_id ?? open.block.therapist_id;
            shut(() => boxRef.current?.querySelector<HTMLElement>(`[data-more="${id}"]`) ?? null);
          }}
        />
      ) : null}
      {open?.kind === "editBlock" ? (
        <BlockDialog
          orgSlug={orgSlug}
          locationId={locationId}
          date={day}
          edit={open.block}
          // Its own room or therapist stays a choice after it is no longer used here.
          rooms={withOwn(liveRooms, open.block.room_id, (id) => ({
            id,
            name: open.name,
            kind: "other",
            capacity: 1,
          }))}
          therapists={withOwn(livePeople, open.block.therapist_id, (id) => ({
            id,
            name: open.name,
          }))}
          onStale={() => router.refresh()}
          onClose={() => shut()}
          // It may have moved to another column, or another day.
          onSaved={() => {
            const { id } = open.block;
            const find = () =>
              boxRef.current?.querySelector<HTMLElement>(`[data-block="${id}"] button`);
            shut(() => find() ?? opener.current);
            focusAfterRead.current = find;
          }}
        />
      ) : null}
      {open?.kind === "move" ? (
        <MoveDialog
          name={groupName(open.card.lead)}
          guests={moveGroup(current, open.card.lead.id).length}
          appointment={open.card.lead}
          day={day}
          needsTherapist={
            treatmentOf(open.card.lead.treatment_id)?.needsTherapist ??
            open.card.lead.therapist_id !== null
          }
          people={livePeople}
          rooms={liveRooms}
          bookingHref={`${base}/appointments/${open.card.lead.id}`}
          onMove={(target) => {
            const { lead } = open.card;
            shut(() => bookingLink(lead.id) ?? null);
            void move(lead, target);
          }}
          onClose={() => shut()}
        />
      ) : null}
    </div>
  );
}

/** `list`, and the one with this id made up from what is known of it when it is not there. */
const withOwn = <T extends { id: string }>(
  list: T[],
  id: string | null,
  make: (id: string) => T,
) => (!id || list.some((x) => x.id === id) ? list : [...list, make(id)]);
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** Widths in rem: a column, one of several bookings side by side, and the places-used strip. */
const COLUMN_REM = 13;
const LANE_REM = 10;
const STRIP_REM = 4.5;

type CardBox = {
  card: DiaryCard;
  top: number;
  height: number;
  /** Where the booking really ends, when a short one is drawn taller. */
  end: number;
  lane: number;
  lanes: number;
};

/** Works out where a column's bookings sit; the column widens to fit those side by side. */
function Column({
  cards,
  strip,
  day,
  from,
  height,
  children,
}: {
  cards: DiaryCard[];
  strip: boolean;
  day: string;
  from: number;
  height: number;
  children: (boxes: CardBox[], minWidth: number) => React.ReactNode;
}) {
  const real = cards.map((card) => {
    const start = Math.max(from, dayMinutes(card.lead.starts_at, day));
    const end = Math.max(start, dayMinutes(card.lead.ends_at, day));
    return {
      id: card.lead.id,
      top: Math.min((start - from) * PX_PER_MINUTE, height - CARD_MIN),
      height: (end - start) * PX_PER_MINUTE,
    };
  });
  const heights = compactHeights(real, height);
  const drawn = real.map((b) => ({ ...b, height: heights.get(b.id)! }));
  const { lane, lanes, count } = assignLanes(drawn);
  return children(
    drawn.map((b, i) => ({
      card: cards[i],
      top: b.top,
      height: b.height,
      end: b.top + real[i].height,
      lane: lane.get(b.id)!,
      lanes: lanes.get(b.id)!,
    })),
    Math.max(COLUMN_REM, count * LANE_REM + (strip ? STRIP_REM : 0)),
  );
}

function HourLines({ hours, topOf }: { hours: number[]; topOf: (m: number) => number }) {
  return hours
    .slice(1)
    .map((h) => (
      <div
        key={h}
        aria-hidden
        className="bg-border pointer-events-none absolute inset-x-0 h-px"
        style={{ top: topOf(h) }}
      />
    ));
}

/** Blocked time: dark hatching with the word and the reason; a button for people who may unblock. */
function Block({
  block,
  top,
  bottom,
  limit,
  edges,
  times,
  name,
  onOpen,
}: {
  block: DiaryBlock;
  top: number;
  bottom: number;
  /** Where the hours shown end. */
  limit: number;
  edges: ReturnType<typeof blockEdges>;
  times: ReturnType<typeof blockTimes>;
  name: string;
  onOpen?: (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const t = useTranslations("spa.board");
  const height = Math.max(CARD_MIN, bottom - top);
  const className = cn(
    BLOCK_CLASS,
    "flex h-full w-full items-start overflow-hidden rounded-sm border-2 p-0.5 text-left text-xs leading-4",
    // Open at the edge of the day that it runs past.
    edges.before && top <= 0 && "rounded-t-none border-t-0",
    edges.after && bottom >= limit && "rounded-b-none border-b-0",
  );
  const body = (
    <span className="bg-ink text-ink-foreground max-h-full overflow-hidden rounded-md px-1.5 break-words">
      <span className="font-semibold">{t("blocked")}</span>{" "}
      <span className="tabular-nums">
        {t(edges.before || edges.after ? "blockedAcross" : "blockedTime", times)}
      </span>
      {block.reason ? ` · ${block.reason}` : null}
    </span>
  );
  if (bottom <= top) return null;
  return (
    <li
      // Under a booking it comes to the front while it has the focus, so the focus is always seen.
      className="absolute inset-x-0.5 focus-within:z-10"
      style={{ top, height }}
      data-block={block.id}
    >
      {onOpen ? (
        <button
          type="button"
          aria-haspopup="dialog"
          className={cn(className, "focus-visible:outline-offset-[-3px]")}
          onClick={onOpen}
        >
          {body}
          <span className="sr-only">, {name}</span>
        </button>
      ) : (
        <div className={className}>{body}</div>
      )}
    </li>
  );
}

/** "6 of 8 places" beside the bookings of a shared room, for each period with guests in it. */
function Places({
  top,
  bottom,
  from,
  to,
  used,
  of,
}: {
  top: number;
  bottom: number;
  from: string;
  to: string;
  used: number;
  of: number;
}) {
  const t = useTranslations("spa.board");
  const height = bottom - top;
  const full = used >= of;
  return (
    <li
      className={cn(
        "absolute left-0 overflow-hidden border-y px-1 text-center text-xs leading-4",
        full
          ? "border-warning bg-warning-tint text-warning font-semibold"
          : "border-input bg-surface text-foreground",
      )}
      style={{ top, height, width: `${STRIP_REM - 0.25}rem` }}
    >
      <span className="sr-only">{t("placesPeriod", { from, to, used, of })}</span>
      {/* Whole lines only: a short time says "3 of 8" without half of the next word. */}
      <span
        aria-hidden
        className={height < 18 ? "hidden" : cn("block", height < 34 && "h-4 overflow-hidden")}
      >
        {full && height >= 50 ? <span className="block">{t("full")}</span> : null}
        {t("placesUsed", { used, of })}
      </span>
    </li>
  );
}

/**
 * One booking, or the guests of one booking who share a time. As many whole lines as fit are
 * shown and a line that is too long stops after a whole word; the link's name says everything.
 */
function Card({
  card,
  box,
  limit,
  href,
  name,
  treatment,
  where,
  saving,
  movable,
  onPickUp,
  onMove,
}: {
  card: DiaryCard;
  box: Omit<CardBox, "card">;
  limit: number;
  href: string;
  name: string;
  treatment: string;
  /** The room, or the therapist in a room's own column; null when there is nothing to add. */
  where: string | null;
  saving: boolean;
  movable: boolean;
  onPickUp: (e: React.PointerEvent<HTMLElement>) => void;
  onMove: (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const t = useTranslations("spa.board");
  const td = useTranslations("spa.diary");
  const a = card.lead;
  const tone = bookingTone(a);
  const start = formatClock(a.starts_at);
  const time = `${start}–${formatClock(a.ends_at)}`;
  const live = a.status === "booked" || a.status === "checked_in";
  const status = [t(`tone.${tone}`), a.source === "integration" ? td("imported") : null]
    .filter(Boolean)
    .join(" · ");
  // 15 px lines inside a 2 px border, with 4 px padding when there is more than one.
  const lines = Math.max(1, Math.floor((box.height - 12) / 15));
  const row = cn("block", lines < 6 && "h-[15px] overflow-hidden");
  const clash = card.clash ? (
    <span className="bg-danger-solid text-danger-solid-foreground rounded px-1 font-semibold">
      {td("clash")}
    </span>
  ) : null;
  const clock = (text: string) => (
    <span className={cn("font-semibold tabular-nums", tone === "cancelled" && "line-through")}>
      {text}
    </span>
  );
  const bottom = box.top + box.height;
  // The room is ready this long after the real end, even when a short booking is drawn taller.
  const ready = live ? Math.min(limit, box.end + a.turnover_minutes * PX_PER_MINUTE) : 0;
  const full = [
    time,
    status,
    card.clash ? td("clash") : null,
    name,
    treatment,
    where,
    live && a.turnover_minutes > 0 ? td("turnoverAfter", { minutes: a.turnover_minutes }) : null,
  ];
  return (
    <li
      className="group pointer-events-auto absolute px-0.5 data-dragging:opacity-50"
      style={{
        top: box.top,
        height: box.height,
        left: `${(box.lane * 100) / box.lanes}%`,
        width: `${100 / box.lanes}%`,
      }}
      aria-busy={saving || undefined}
      onPointerDown={movable && !saving ? onPickUp : undefined}
    >
      {ready > bottom ? (
        <span
          aria-hidden
          className={cn(TURNOVER_CLASS, "absolute inset-x-0.5 rounded-b-sm border")}
          style={{ top: box.height, height: ready - bottom }}
        />
      ) : null}
      <Link
        href={href}
        draggable={false}
        data-booking={a.id}
        data-tone={tone}
        className={cn(
          "relative flex h-full flex-col overflow-hidden rounded-sm border-2 px-2 text-xs leading-[15px] [-webkit-touch-callout:none] focus-visible:outline-offset-[-3px]",
          TONE_CLASS[tone],
          TONE_BLOCK[tone],
          card.clash && "block-3d-clash",
          card.clash && (tone === "booked" ? "border-diary-booked-clash" : "border-danger"),
          lines === 1 ? "justify-center" : "py-1",
          movable && "cursor-grab select-none pointer-coarse:pr-12",
          saving && "cursor-progress",
        )}
      >
        <span className="sr-only">{full.filter(Boolean).join(", ")}</span>
        <span
          aria-hidden
          className="block shrink-0 overflow-hidden break-words"
          style={{ height: lines * 15 }}
        >
          {lines < 4 ? (
            <span className={row}>
              {clock(start)} {clash} {saving ? t("saving") : status}
              {lines === 1 ? ` · ${name}` : null}
            </span>
          ) : (
            <>
              <span className={row}>{clock(time)}</span>
              <span className={row}>
                {clash} {saving ? t("saving") : status}
              </span>
            </>
          )}
          {lines > 1 ? <span className={cn(row, "font-semibold")}>{name}</span> : null}
          {lines > 2 ? <span className={row}>{treatment}</span> : null}
          {lines > 4 && where ? <span className={row}>{where}</span> : null}
        </span>
      </Link>
      {movable ? (
        <button
          type="button"
          aria-label={t("moveNamed", { name, time: start })}
          aria-haspopup="dialog"
          disabled={saving}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onMove}
          className={cn(
            "bg-surface text-foreground border-input absolute right-1.5 inline-flex items-center justify-center rounded-md border opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-0 pointer-coarse:right-0.5 pointer-coarse:w-11 pointer-coarse:opacity-100",
            box.height >= 52
              ? "top-1 size-7 pointer-coarse:h-11"
              : "top-0 size-6 pointer-coarse:h-full",
          )}
        >
          <Move className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </li>
  );
}
