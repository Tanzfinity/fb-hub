"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { isoToLondonLocal } from "@/core/time";
import { cn } from "@/lib/utils";
import type { RotaShift } from "../data";
import { moveShift, snap, toUpdateOp } from "../day-drag";
import { ReviewDialog } from "./review-dialog";

/**
 * Dragging shifts on the Day view (owner, 15/12/2026). Managers drag a bar along its row to
 * change the times (snapped to 15 minutes, the length kept) or onto another person's row to
 * give them the shift. Moves wait in a save bar and go through the same review and checks as
 * the week grid (ReviewDialog → reviewRotaChanges). A bar is still a link to the shift page,
 * which is the way to change times without dragging; Escape cancels a drag.
 */

type Move = { delta: number; member: string | null };
type Ctx = {
  moves: Map<string, Move>;
  setMove: (shift: RotaShift, move: Move) => void;
  names: Map<string, string>;
};
const DragContext = createContext<Ctx | null>(null);

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);

export function DayTimeline({
  orgSlug,
  locationId,
  week,
  names,
  days,
  children,
}: {
  orgSlug: string;
  locationId: string;
  week: string;
  /** Membership id → name, for "to Alice" and the review. */
  names: [string, string][];
  days: { date: string; label: string }[];
  children: React.ReactNode;
}) {
  const t = useTranslations("rota.dayDrag");
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [moves, setMoves] = useState(new Map<string, Move>());
  const [shifts, setShifts] = useState(new Map<string, RotaShift>());
  const [reviewing, setReviewing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const nameMap = new Map(names);

  const setMove = (shift: RotaShift, move: Move) => {
    setMessage(null);
    setShifts((m) => new Map(m).set(shift.id, shift));
    setMoves((m) => {
      const next = new Map(m);
      if (move.delta === 0 && move.member === shift.membership_id) next.delete(shift.id);
      else next.set(shift.id, move);
      return next;
    });
  };
  const ops = [...moves].flatMap(([id, mv]) => {
    const s = shifts.get(id);
    return s ? [toUpdateOp(s, moveShift(s, mv.delta), mv.member)] : [];
  });
  const publishedTouched = [...moves.keys()].filter(
    (id) => shifts.get(id)?.status === "published",
  ).length;

  return (
    <DragContext.Provider value={{ moves, setMove, names: nameMap }}>
      <p className="text-muted-foreground text-xs">{t("hint")}</p>
      {children}
      {moves.size ? (
        <div
          role="status"
          className="bg-surface border-border sticky bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-3 rounded-[10px] border p-3 shadow-md md:bottom-3"
        >
          <span className="text-sm font-semibold">{t("unsaved", { count: moves.size })}</span>
          <Button size="sm" onClick={() => setReviewing(true)}>
            {t("review")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMoves(new Map())}>
            {t("discard")}
          </Button>
        </div>
      ) : message ? (
        <p role="status" className="text-success text-sm font-semibold">
          {message}
        </p>
      ) : null}
      {reviewing ? (
        <ReviewDialog
          orgSlug={orgSlug}
          locationId={locationId}
          week={week}
          mode="save"
          changes={ops}
          summary={{
            added: 0,
            changed: ops.length,
            removed: 0,
            daysOff: 0,
            leave: 0,
            publishedTouched,
          }}
          names={nameMap}
          days={days}
          onClose={() => setReviewing(false)}
          onDone={(done) => {
            setReviewing(false);
            setMoves(new Map());
            setMessage(done ?? null);
            startRefresh(() => router.refresh());
          }}
        />
      ) : null}
    </DragContext.Provider>
  );
}

/**
 * One draggable shift bar. `left` and `width` are percentages of the row's track, which spans
 * `span` minutes; the bar's row track carries `data-day-track` and `data-member`.
 */
export function DragBar({
  shift,
  left,
  width,
  span,
  href,
  className,
  title,
  children,
}: {
  shift: RotaShift;
  left: number;
  width: number;
  span: number;
  href: string;
  className: string;
  title: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(DragContext);
  const t = useTranslations("rota.dayDrag");
  const ref = useRef<HTMLAnchorElement>(null);
  const drag = useRef<{ x: number; y: number; width: number; id: number } | null>(null);
  const moved = useRef(false);
  const [offset, setOffset] = useState<{ dx: number; dy: number; width: number } | null>(null);
  const saved = ctx?.moves.get(shift.id);
  const base = saved?.delta ?? 0;
  const member = saved?.member ?? shift.membership_id;

  const minutes = (dx: number, width: number) => snap((dx / width) * span) + base;
  const cancel = () => {
    if (drag.current) ref.current?.releasePointerCapture?.(drag.current.id);
    drag.current = null;
    setOffset(null);
  };

  useEffect(() => {
    if (!offset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        moved.current = false;
        cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const preview = moveShift(shift, offset ? minutes(offset.dx, offset.width) : base);
  const time = `${hhmm(preview.starts_at)}–${hhmm(preview.ends_at)}`;
  const reassigned = member !== shift.membership_id;

  return (
    <>
      {/* While it moves, a dashed line keeps the place it came from. */}
      {offset ? (
        <span
          aria-hidden
          className="block-place pointer-events-none absolute inset-y-1 max-md:hidden print:hidden"
          style={{ left: `calc(${left}% + ${(base / span) * 100}%)`, width: `${width}%` }}
        />
      ) : null}
      <Link
        ref={ref}
        href={href}
        title={title}
        draggable={false}
        className={cn(
          className,
          "cursor-grab touch-none select-none hover:brightness-95",
          offset && "block-3d-lifted z-10 cursor-grabbing shadow-lg",
          saved && "block-3d-unsaved ring-primary ring-2 ring-offset-1",
        )}
        style={{
          left: `calc(${left}% + ${(base / span) * 100}%)`,
          width: `${width}%`,
          transform: offset ? `translate(${offset.dx}px, ${offset.dy}px)` : undefined,
        }}
        onPointerDown={(e) => {
          if (!ctx || e.button !== 0) return;
          const track = e.currentTarget.closest<HTMLElement>("[data-day-track]");
          if (!track) return;
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            width: track.getBoundingClientRect().width,
            id: e.pointerId,
          };
          moved.current = false;
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x;
          const dy = e.clientY - drag.current.y;
          if (!moved.current && Math.hypot(dx, dy) < 5) return;
          moved.current = true;
          setOffset({ dx, dy, width: drag.current.width });
        }}
        onPointerUp={(e) => {
          if (!drag.current || !ctx) return;
          if (moved.current) {
            const dx = e.clientX - drag.current.x;
            const target = document
              .elementsFromPoint(e.clientX, e.clientY)
              .map((el) => (el as HTMLElement).closest<HTMLElement>("[data-day-track]"))
              .find(Boolean);
            // Dropped on a person's row gives them the shift; an open-shift row or outside keeps it.
            const to = target?.dataset.member || member;
            ctx.setMove(shift, { delta: minutes(dx, drag.current.width), member: to });
          }
          cancel();
        }}
        onPointerCancel={cancel}
        onClick={(e) => {
          // A drag is not a click: stay on the page.
          if (moved.current) {
            e.preventDefault();
            moved.current = false;
          }
        }}
      >
        {offset || saved ? (
          <span className="bg-surface text-foreground mr-1.5 rounded px-1 font-semibold tabular-nums">
            {time}
          </span>
        ) : null}
        {reassigned && member ? (
          <span className="bg-primary text-primary-foreground mr-1.5 rounded px-1 font-semibold">
            {t("moveTo", { name: ctx?.names.get(member) ?? "" })}
          </span>
        ) : null}
        {children}
      </Link>
    </>
  );
}
