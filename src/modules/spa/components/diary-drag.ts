"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import {
  dayMinutes,
  lengthMinutes,
  movedStart,
  PX_PER_MINUTE,
  type DiaryAppointment,
} from "../diary";

/** How long a finger rests on a booking before it can be dragged. */
const HOLD_MS = 500;
/** Dragging this close to an edge of the diary scrolls it. */
const EDGE = 48;
/** The fixed row of names and column of times, which cover the scrolled diary. */
const HEADER = 44;
const GUTTER = 56;

/** On the diary while the click that a drag leaves behind may still arrive. */
const DRAG_CLICK = "data-drag-click";

export type DropSpot = { column: number; start: number };

type Pending = {
  a: DiaryAppointment;
  source: HTMLElement;
  x: number;
  y: number;
  pointer: number;
  /** The booking's start, and the time under the pointer when it was picked up, in minutes. */
  start: number;
  pointed: number;
  touch: boolean;
  hold?: ReturnType<typeof setTimeout>;
};

/**
 * Dragging bookings on the diary, as on the rota board (rota-board.tsx). A mouse or pen drags
 * after a small movement; on a touch screen a swipe still scrolls, and press-and-hold picks a
 * booking up. Nothing re-renders while dragging: the outline of the new place is written straight
 * to the page. Escape, or letting go outside the diary, cancels.
 */
export function useDiaryDrag({
  enabled,
  boxRef,
  ghostRef,
  day,
  from,
  to,
  describe,
  onDrop,
}: {
  enabled: boolean;
  /** The scrolling diary; its columns carry `data-column` and hold one `data-track` each. */
  boxRef: RefObject<HTMLElement | null>;
  ghostRef: RefObject<HTMLElement | null>;
  day: string;
  /** The hours shown, in minutes. */
  from: number;
  to: number;
  /** The words on the outline, and whether the booking may go there. */
  describe: (a: DiaryAppointment, spot: DropSpot) => { text: string; allowed: boolean };
  onDrop: (a: DiaryAppointment, spot: DropSpot) => void;
}) {
  const pending = useRef<Pending | null>(null);
  const dragging = useRef(false);
  const beginRef = useRef<() => void>(undefined);
  const latest = useRef({ day, from, to, describe, onDrop });
  useEffect(() => {
    latest.current = { day, from, to, describe, onDrop };
  });

  useEffect(() => {
    if (!enabled) return;
    const at = { x: 0, y: 0 };
    let frame = 0;
    // Marked on the page, so a link handler outside the diary can leave the drag's click alone.
    const leaveClick = () => boxRef.current?.setAttribute(DRAG_CLICK, "");
    const takeClicks = () => boxRef.current?.removeAttribute(DRAG_CLICK);

    /** The part of the diary on screen that is not under its fixed names and times. */
    const view = () => {
      const r = boxRef.current!.getBoundingClientRect();
      return {
        left: Math.max(0, r.left + GUTTER),
        right: Math.min(window.innerWidth, r.right),
        top: Math.max(0, r.top + HEADER),
        bottom: Math.min(window.innerHeight, r.bottom),
      };
    };
    const spotAt = (p: Pending): (DropSpot & { track: DOMRect }) | null => {
      const box = boxRef.current;
      if (!box) return null;
      const v = view();
      if (at.x < v.left - GUTTER || at.x > v.right || at.y < v.top - HEADER || at.y > v.bottom)
        return null;
      const x = Math.max(at.x, v.left);
      for (const el of box.querySelectorAll<HTMLElement>("[data-column]")) {
        const track = el.querySelector<HTMLElement>("[data-track]")!.getBoundingClientRect();
        if (x < track.left || x >= track.right) continue;
        const { from, to } = latest.current;
        // Read off the diary itself, so scrolling it while dragging counts as movement too.
        const moved = from + (at.y - track.top) / PX_PER_MINUTE - p.pointed;
        return {
          column: Number(el.dataset.column),
          start: movedStart(p.start, moved, lengthMinutes(p.a), from, to),
          track,
        };
      }
      return null;
    };
    const paint = () => {
      const p = pending.current;
      const ghost = ghostRef.current;
      if (!p || !dragging.current || !ghost) return;
      const spot = spotAt(p);
      ghost.hidden = !spot;
      if (!spot) return;
      const origin = ghost.offsetParent!.getBoundingClientRect();
      const { text, allowed } = latest.current.describe(p.a, spot);
      // A booking that began before the hours shown is outlined from the first of them, as drawn.
      const shown = Math.max(spot.start, latest.current.from);
      const top = spot.track.top - origin.top + (shown - latest.current.from) * PX_PER_MINUTE;
      const end = spot.start + lengthMinutes(p.a);
      ghost.style.transform = `translate(${spot.track.left - origin.left}px, ${top}px)`;
      ghost.style.width = `${spot.track.width}px`;
      ghost.style.height = `${Math.max(28, (end - shown) * PX_PER_MINUTE)}px`;
      ghost.dataset.allowed = String(allowed);
      if (ghost.textContent !== text) ghost.textContent = text;
    };
    /**
     * Scrolls the diary, never the page, while the pointer is near one of its edges and has moved
     * towards it: a booking picked up beside an edge stays under the finger.
     */
    const scroll = () => {
      const box = boxRef.current;
      const p = pending.current;
      if (!dragging.current || !box || !p) return;
      const v = view();
      const push = (now: number, start: number, low: number, high: number) =>
        now < low + EDGE && now < start - 8
          ? -Math.min(1, (low + EDGE - now) / EDGE)
          : now > high - EDGE && now > start + 8
            ? Math.min(1, (now - high + EDGE) / EDGE)
            : 0;
      const dx = Math.round(push(at.x, p.x, v.left, v.right) * 14);
      const dy = Math.round(push(at.y, p.y, v.top, v.bottom) * 14);
      if (dx || dy) {
        const before = [box.scrollLeft, box.scrollTop];
        box.scrollLeft += dx;
        box.scrollTop += dy;
        if (box.scrollLeft !== before[0] || box.scrollTop !== before[1]) paint();
      }
      frame = requestAnimationFrame(scroll);
    };
    const begin = () => {
      const p = pending.current;
      if (!p) return;
      dragging.current = true;
      p.source.setAttribute("data-dragging", "");
      document.body.style.cursor = "grabbing";
      window.getSelection()?.removeAllRanges();
      paint();
      frame = requestAnimationFrame(scroll);
    };
    // The touch hold timer picks the booking up where the finger is.
    beginRef.current = () => {
      if (!pending.current) return;
      pending.current.hold = undefined;
      at.x = pending.current.x;
      at.y = pending.current.y;
      begin();
      navigator.vibrate?.(10);
    };
    const stop = () => {
      const p = pending.current;
      clearTimeout(p?.hold);
      cancelAnimationFrame(frame);
      p?.source.removeAttribute("data-dragging");
      pending.current = null;
      dragging.current = false;
      if (ghostRef.current) ghostRef.current.hidden = true;
      document.body.style.removeProperty("cursor");
    };
    const onMove = (e: PointerEvent) => {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointer) return;
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (!dragging.current) {
        // Before the hold completes, a moving finger is a scroll, not a drag.
        if (p.touch) {
          if (far > 10) stop();
          return;
        }
        // A mouse drag starts after a small movement, so clicks stay clicks.
        if (far < 6) return;
        begin();
      }
      if (!p.touch) e.preventDefault();
      at.x = e.clientX;
      at.y = e.clientY;
      paint();
    };
    const finish = (e: PointerEvent, cancel: boolean) => {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointer) return;
      if (!dragging.current) return stop();
      at.x = e.clientX;
      at.y = e.clientY;
      const spot = cancel ? null : spotAt(p);
      stop();
      leaveClick();
      // A touch screen may send its click a little after the finger lifts.
      setTimeout(takeClicks, p.touch ? 400 : 0);
      if (spot) latest.current.onDrop(p.a, { column: spot.column, start: spot.start });
    };
    const onUp = (e: PointerEvent) => finish(e, false);
    const onCancel = (e: PointerEvent) => finish(e, true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !dragging.current) return;
      e.preventDefault();
      stop();
      // The button or finger is still down: its click must not open the booking.
      leaveClick();
      const clear = () => setTimeout(takeClicks, 400);
      window.addEventListener("pointerup", clear, { once: true });
    };
    // While a touch drag is on, the page must not scroll or zoom.
    const onTouch = (e: TouchEvent) => {
      if (dragging.current && pending.current?.touch && e.cancelable) e.preventDefault();
    };
    // A long press would otherwise open the browser's link menu.
    const onContext = (e: Event) => {
      if (pending.current?.touch) e.preventDefault();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchmove", onTouch, { passive: false });
    window.addEventListener("contextmenu", onContext);
    return () => {
      stop();
      beginRef.current = undefined;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("contextmenu", onContext);
    };
  }, [enabled, boxRef, ghostRef]);

  const pickUp = useCallback((e: React.PointerEvent<HTMLElement>, a: DiaryAppointment) => {
    if (e.button !== 0 || !e.isPrimary || dragging.current) return;
    clearTimeout(pending.current?.hold);
    pending.current = null;
    const track = e.currentTarget.closest<HTMLElement>("[data-track]");
    if (!track) return;
    const { day, from } = latest.current;
    const touch = e.pointerType === "touch";
    pending.current = {
      a,
      source: e.currentTarget,
      x: e.clientX,
      y: e.clientY,
      pointer: e.pointerId,
      start: dayMinutes(a.starts_at, day),
      pointed: from + (e.clientY - track.getBoundingClientRect().top) / PX_PER_MINUTE,
      touch,
      hold: touch ? setTimeout(() => beginRef.current?.(), HOLD_MS) : undefined,
    };
  }, []);
  /** True for the click that a drag leaves behind, which must not open anything. */
  const isDragClick = useCallback(() => boxRef.current?.hasAttribute(DRAG_CLICK), [boxRef]);
  return { pickUp, isDragClick };
}
