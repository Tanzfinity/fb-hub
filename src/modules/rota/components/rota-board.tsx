"use client";

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BarChart3,
  Crosshair,
  GraduationCap,
  LayoutGrid,
  LayoutTemplate,
  CalendarClock,
  Lock,
  LockOpen,
  Maximize2,
  Plane,
  Plus,
  Minimize2,
  MessageSquare,
  RotateCcw,
  Save,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { DepartmentIcon } from "@/components/ui/department-icon";
import { deptClass } from "@/core/department-colours";
import { isoToLondonLocal } from "@/core/time";
import { variance } from "../forecast";
import { cn } from "@/lib/utils";
import {
  applyDraft,
  dayKey,
  diffDraft,
  isNewId,
  shiftDate,
  summarise,
  type BoardShift,
  type DraftOp,
} from "../draft";
import { workedHours } from "../working-time";
import { CellMenu, LeaveMenu, newShiftId, ShiftMenu } from "./cell-menu";
import { LeaveDialog, type LeaveTypeOption } from "./leave-dialog";
import { deleteLeave } from "../leave-window-actions";
import { useLeaveGuard } from "@/lib/leave-guard";
import { keepsDraft } from "../keeps-draft";
import { ReviewDialog } from "./review-dialog";
import { AddPersonMenu, PersonMenu } from "./person-menu";
import { BuildDialog } from "./build-dialog";
import { moreItem } from "./more-item";
import { MoreMenu, MoreSection } from "./more-menu";
import { NoticeButton } from "./notice-button";
import { headButton } from "./head-button";
import { publishButton } from "../publish-state";
import { RotaHead } from "./rota-head";
import { DayWeather } from "@/components/weather/day-weather";
import type { DayWeather as DayWeatherData } from "@/core/weather";
import { groupLine, shiftName } from "../head";
import type { MealGuests, RotaEventLine } from "../guests";
import { revertRotaWeek } from "../board-actions";
import { setWeekLock } from "../calendar-actions";
import { ADD_SHIFT_DAY } from "./person-day-picker";

const MEALS = ["breakfast", "lunch", "dinner"] as const;
/** Meal letter badges in the --meal-* colours (tokens, light and dark). */
const MEAL_BADGE: Record<(typeof MEALS)[number], string> = {
  breakfast: "border-transparent bg-(--meal-breakfast-bg) text-(--meal-breakfast-fg)",
  lunch: "border-transparent bg-(--meal-lunch-bg) text-(--meal-lunch-fg)",
  dinner: "border-transparent bg-(--meal-dinner-bg) text-(--meal-dinner-fg)",
};

/**
 * The rota board: a dense, spreadsheet-style week with a sticky header row and
 * staff column. Managers edit it as a draft (drag to move, Shift-drag to copy,
 * or use each shift's menu), then review the checks and save; nothing is
 * written before that. Staff see the published rota read-only.
 */

type Option = { id: string; name: string };
/** How long a finger rests on a shift before it can be dragged. */
const HOLD_MS = 500;
export type BoardPerson = {
  membershipId: string;
  name: string;
  role: string | null;
  contracted: number | null;
  employmentType: string | null;
  isSelf: boolean;
  /** They left or are suspended: their shifts can be moved, and they get no new ones. */
  gone?: boolean;
  /** The department used for grouping ("none" when not assigned). */
  group: string;
  /** Planning tags (managers only; empty for staff). */
  tagIds: string[];
  defaultDepartment: string | null;
};
export type BoardDay = {
  date: string;
  label: string;
  long: string;
  /** The column heading ("Mon 14"); the label when not given. */
  short?: string;
};

export type RotaBoardProps = {
  orgSlug: string;
  locationId: string;
  week: string;
  today: string;
  days: BoardDay[];
  people: BoardPerson[];
  /** People who can be added to the board ("+ Add person"): not shown yet. */
  others: BoardPerson[];
  shifts: BoardShift[];
  daysOff: string[];
  leave: {
    id?: string;
    membershipId: string;
    from: string;
    to: string;
    label: string;
    approved: boolean;
  }[];
  /** "membershipId|date" → when they are not available (managers only). */
  unavailable: Record<string, string>;
  departments: { id: string; name: string; colour: string; kind: string; spa: boolean }[];
  plannable: Option[];
  requireDepartment: boolean;
  leaveTypes: LeaveTypeOption[];
  /** Saved templates at this property (managers only). */
  templates: { id: string; name: string }[];
  bankHolidays: Record<string, string>;
  /** Hours needed each day from the staffing levels. */
  targetHours: Record<string, number>;
  /** Saved-rota warnings, already worded. */
  shiftWarnings: Record<string, string[]>;
  personWarnings: Record<string, string[]>;
  group: "staff" | "department" | "stacked" | "role" | "shiftGroup";
  /** Staff tags for filtering, grouping and spotlight (managers only). */
  tags: { id: string; name: string; colour: string }[];
  manager: boolean;
  /** The week is locked: shown read-only, even to managers. */
  locked: boolean;
  /** Can lock or unlock weeks (rota.lock). */
  canLock: boolean;
  /** Per day: opening hours, events and blackouts, forecast and comment count. */
  dayInfo: Record<
    string,
    {
      hours: string | null;
      events: { kind: string; name: string }[];
      covers: number | null;
      suggested: number | null;
      comments: number;
    }
  >;
  /** Time bands to count who is on (e.g. Breakfast 07:00–11:00). */
  bands: { name: string; start: string; end: string }[];
  /** This week's hours budget (managers only). */
  hoursBudget: number | null;
  /** Said in place of the budget to someone who may not see it (they run one department). */
  budgetLimited?: string;
  weekPlanHref: string | null;
  shiftHref: string;
  employmentLabels: Record<string, string>;
  /** Server-rendered extras: the cover row, open-shift controls, labour cost and tools. */
  coverCells?: Record<string, React.ReactNode>;
  openShiftExtras?: Record<string, React.ReactNode>;
  /**
   * Server-rendered, read-only lines under each day header, keyed by date (YYYY-MM-DD).
   * Other modules (e.g. hotel figures) come in through here, so the rota never imports them.
   */
  dayHeaderExtras?: Record<string, React.ReactNode>;
  /** "Guests expected" row: per meal by day, the week's events and the week's dinners. */
  guests?: {
    days: Record<string, MealGuests>;
    events: Record<string, RotaEventLine[]>;
    weekDinners: number | null;
    /** Figures typed in for the whole property are not theirs to see: said instead of "No data". */
    limited?: { note: string; cell: string };
  };
  /**
   * Met Office forecast by day (symbol, high and low), and the line under the grid: the credit
   * when any day has weather, otherwise "No weather data" (with a manager link to set the site
   * position). Absent days show nothing.
   */
  weather?: { days: Record<string, DayWeatherData>; note?: React.ReactNode };
  statsExtra?: React.ReactNode;
  tools?: React.ReactNode;
  /** What publishing would announce: new drafts, changed shifts and removals. */
  publish?: { drafts: number; changed: number; removed: number; published: number };
  /**
   * The page head (FINAL-rota board): title, week line and the server-rendered week buttons,
   * Print, More menu links, department pills, badges (Working Time warnings) and notes.
   */
  head?: {
    title: string;
    line: React.ReactNode;
    nav: React.ReactNode;
    print: React.ReactNode;
    more: React.ReactNode;
    moreLabel: string;
    departments: React.ReactNode;
    /** Small notice buttons from the page (Working Time warnings, practice figures). */
    notices?: React.ReactNode;
    /** "Busy days this week" text, from real figures; null hides the button. */
    busy?: string | null;
    /** The busy button's short label, e.g. "Busy: Tue, Fri". */
    busyLabel?: string | null;
    /** The busiest day: "Add a shift" in the note chooses it in the shift form. */
    busyDay?: string | null;
  };
};

const hhmm = (iso: string) => isoToLondonLocal(iso).slice(11, 16);

/** Whether the stats panel is open, remembered in this browser. Closing it deletes the setting (cookie notice). */
const STATS_KEY = "rota.statsOpen";
const statsListeners = new Set<() => void>();
function readStats() {
  try {
    return localStorage.getItem(STATS_KEY) === "1";
  } catch {
    return false;
  }
}
function writeStats(open: boolean) {
  try {
    if (open) localStorage.setItem(STATS_KEY, "1");
    else localStorage.removeItem(STATS_KEY);
  } catch {}
  statsListeners.forEach((l) => l());
}
function subscribeStats(l: () => void) {
  statsListeners.add(l);
  return () => statsListeners.delete(l);
}
const NARROW = "(max-width: 767px)";
const readNarrow = () => window.matchMedia(NARROW).matches;
function subscribeNarrow(l: () => void) {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener("change", l);
  return () => mq.removeEventListener("change", l);
}

/** A rota row that is only drawn again when its signature or the shared context changes. */
const BoardRow = memo(
  function BoardRow({ render }: { sig: string; ctx: object; render: () => React.ReactNode }) {
    return <tr>{render()}</tr>;
  },
  (a, b) => a.sig === b.sig && a.ctx === b.ctx,
);
const round = (n: number) => Math.round(n * 10) / 10;
const hoursOf = (s: BoardShift) =>
  workedHours({ startsAt: s.startsAt, endsAt: s.endsAt, breakMinutes: s.breakMinutes });

export function RotaBoard(props: RotaBoardProps) {
  const t = useTranslations("rota");
  const keep = useKeep();
  const tb = useTranslations("rota.board");
  const router = useRouter();
  const notice = useNotice();
  const { manager, days } = props;
  // People added to the board with "+ Add person" (until the page reloads; once
  // they have shifts here they are listed anyway).
  const [added, setAdded] = useState<string[]>([]);
  const people = useMemo(() => {
    const shown = new Set(props.people.map((p) => p.membershipId));
    return [
      ...props.people,
      ...props.others.filter((o) => added.includes(o.membershipId) && !shown.has(o.membershipId)),
    ];
  }, [props.people, props.others, added]);
  const everyone = useMemo(() => [...props.people, ...props.others], [props.people, props.others]);
  /** For the shift menus' person pickers (built once, not per shift). */
  const personOptions = useMemo(
    () =>
      people.filter((p) => !p.gone).map((p) => ({ membershipId: p.membershipId, name: p.name })),
    [people],
  );
  const [ops, setOps] = useState<DraftOp[]>([]);
  /**
   * Set when a save has answered: how many draft changes it saved and the rota they were
   * made on. The board keeps showing them, with editing paused, until the refreshed rota
   * arrives, so nothing flickers back and nothing can be saved twice.
   */
  const [saved, setSaved] = useState<{ count: number; base: unknown } | null>(null);
  // Managers edit the board unless the week is locked or a save is still refreshing.
  const editable = manager && !props.locked && !saved;
  const [reviewing, setReviewing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [building, setBuilding] = useState(false);
  /** The leave window, open for a person and day (or just a day, from the toolbar). */
  const [leaveFor, setLeaveFor] = useState<{ membershipId?: string; date: string } | null>(null);
  const [reverting, startRevert] = useTransition();
  const [locking, startLock] = useTransition();
  // The stats panel starts closed so the grid gets the room; the choice is remembered.
  const statsOpen = useSyncExternalStore(subscribeStats, readStats, () => false);
  const setStatsOpen = (f: (v: boolean) => boolean) => writeStats(f(readStats()));
  // Full screen: the grid (and the stats panel) fill the window.
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[role=dialog]")) setFull(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.removeProperty("overflow");
      window.removeEventListener("keydown", onKey);
    };
  }, [full]);
  // Phones get a day-by-day list instead of the grid; only drawn on small screens.
  const narrow = useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [tagFilter, setTagFilter] = useState<Set<string>>(new Set());
  /** "" or "person:id", "role:title", "dept:id", "tag:id", "group:label". */
  const [spotlight, setSpotlight] = useState("");
  const [mode, setMode] = useState<"grid" | "stats">("grid");
  const [, startRefresh] = useTransition();

  const base = useMemo(
    () => ({ shifts: props.shifts, daysOff: new Set(props.daysOff) }),
    [props.shifts, props.daysOff],
  );
  // A newer saved rota from the server replaces the draft's starting point.
  const baseRef = useRef(base);
  useEffect(() => {
    baseRef.current = base;
  }, [base]);

  // The refreshed rota has arrived: the saved changes are now part of it.
  if (saved && saved.base !== base) {
    setSaved(null);
    setOps((o) => o.slice(saved.count));
  }

  const draft = useMemo(() => applyDraft(base, ops), [base, ops]);
  const changes = useMemo(
    () => diffDraft(base, ops, props.locationId),
    [base, ops, props.locationId],
  );
  const summary = useMemo(() => summarise(base, changes), [base, changes]);
  const dirty = changes.length > 0 && !saved;
  const push = useCallback((op: DraftOp) => setOps((o) => [...o, op]), []);
  // Deleting leave is saved at once (not a draft change), like recording it.
  const removeLeave = (leaveId: string) =>
    startRefresh(async () => {
      const r = await keep(() => deleteLeave({ orgSlug: props.orgSlug, leaveId }), {
        repeatable: true,
      });
      if (r.message) notice?.(r.message);
      if (r.status === "success") router.refresh();
    });
  const undo = useCallback(() => {
    if (!saved) setOps((o) => o.slice(0, -1));
  }, [saved]);

  // Warn before leaving with unsaved changes; Ctrl/Cmd+Z undoes the last change.
  const { week } = props;
  const keepsIt = useCallback(
    (to: URL) =>
      keepsDraft(to, {
        week,
        dept: new URLSearchParams(window.location.search).get("dept") ?? "all",
      }),
    [week],
  );
  useLeaveGuard(dirty, tb("leaveConfirm"), keepsIt);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo]);

  // ---- Drag and drop ----
  // Mouse and pen drag after a small movement. On a touch screen a swipe still
  // scrolls: press and hold a shift for half a second, then drag it (a second
  // finger on the screen makes it a copy). The shift menu's Move/Copy remain.
  // Nothing re-renders while dragging: a small label follows the pointer and the
  // cell under it is highlighted directly, so dragging stays smooth on big rotas.
  // The move or copy becomes a draft change when the shift is dropped.
  const pending = useRef<{
    id: string;
    x: number;
    y: number;
    pointer: number;
    /** Touch only: the hold timer, until the hold has started the drag. */
    hold?: ReturnType<typeof setTimeout>;
    touch?: boolean;
  } | null>(null);
  const beginRef = useRef<((copy: boolean) => void) | null>(null);
  const justDragged = useRef(false);
  /** The shift being dragged; `left` and `top` are its box from the pointer that took it. */
  const dragRef = useRef<{
    id: string;
    label: string;
    copy: boolean;
    left: number;
    top: number;
  } | null>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const overRef = useRef<HTMLElement | null>(null);
  const sourceRef = useRef<HTMLElement | null>(null);
  const draftShiftsRef = useRef(draft.shifts);
  useEffect(() => {
    draftShiftsRef.current = draft.shifts;
  }, [draft.shifts]);
  const ghostText = useRef({ move: tb("moveShift"), copy: tb("copyShift") });

  useEffect(() => {
    if (!editable) return;
    const cellAt = (x: number, y: number) =>
      document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-cell]") ?? null;
    // The old place is dashed for a move; a copy leaves the shift where it is.
    const markSource = () => {
      const d = dragRef.current;
      if (d && sourceRef.current) sourceRef.current.dataset.dragging = d.copy ? "copy" : "move";
    };
    const paint = (x: number, y: number) => {
      const d = dragRef.current;
      const ghost = ghostRef.current;
      if (!d || !ghost) return;
      ghost.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
      ghost.textContent = `${d.label} · ${d.copy ? ghostText.current.copy : ghostText.current.move}`;
      ghost.dataset.copy = d.copy ? "true" : "false";
      if (liftRef.current)
        liftRef.current.style.transform = `translate(${x + d.left}px, ${y + d.top}px)`;
      markSource();
      const over = cellAt(x, y);
      if (over !== overRef.current) {
        overRef.current?.removeAttribute("data-drop");
        over?.setAttribute("data-drop", "");
        overRef.current = over;
      }
    };
    const stop = () => {
      overRef.current?.removeAttribute("data-drop");
      overRef.current = null;
      sourceRef.current?.removeAttribute("data-dragging");
      sourceRef.current = null;
      if (ghostRef.current) ghostRef.current.hidden = true;
      liftRef.current?.replaceChildren();
      document.body.style.removeProperty("cursor");
      dragRef.current = null;
    };
    const begin = (copy: boolean) => {
      const p = pending.current;
      if (!p) return false;
      const s = draftShiftsRef.current.find((x) => x.id === p.id);
      if (!s) return false;
      sourceRef.current = document.querySelector<HTMLElement>(`[data-shift="${p.id}"]`);
      const block = sourceRef.current?.querySelector<HTMLElement>("button");
      const box = block?.getBoundingClientRect();
      dragRef.current = {
        id: p.id,
        label: `${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`,
        copy,
        left: (box?.left ?? 0) - p.x,
        top: (box?.top ?? 0) - p.y,
      };
      markSource();
      // A picture of the block, lifted, goes with the pointer.
      if (block && box) {
        const lifted = block.cloneNode(true) as HTMLElement;
        lifted.removeAttribute("id");
        lifted.classList.add("block-3d-lifted");
        lifted.style.width = `${box.width}px`;
        liftRef.current?.replaceChildren(lifted);
      }
      if (ghostRef.current) ghostRef.current.hidden = false;
      document.body.style.cursor = "grabbing";
      window.getSelection()?.removeAllRanges();
      return true;
    };
    // The touch hold timer starts the drag where the finger is.
    beginRef.current = (copy) => {
      const p = pending.current;
      if (!p) return;
      p.hold = undefined;
      if (!begin(copy)) return;
      navigator.vibrate?.(10);
      paint(p.x, p.y);
    };
    const onMove = (e: PointerEvent) => {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointer) return;
      if (p.touch) {
        // Before the hold completes, moving the finger is a scroll, not a drag.
        if (!dragRef.current) {
          if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) {
            clearTimeout(p.hold);
            pending.current = null;
          }
          return;
        }
        paint(e.clientX, e.clientY);
        return;
      }
      if (!dragRef.current) {
        // A drag only starts after the pointer moves a little, so clicks stay clicks.
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
        if (!begin(e.shiftKey || e.altKey)) return;
      }
      e.preventDefault();
      dragRef.current!.copy = e.shiftKey || e.altKey;
      paint(e.clientX, e.clientY);
    };
    // While a touch drag is on, the page must not scroll or zoom; a second
    // finger turns the move into a copy.
    const onTouch = (e: TouchEvent) => {
      const d = dragRef.current;
      if (!d || !pending.current?.touch) return;
      if (e.cancelable) e.preventDefault();
      if (e.touches.length > 1 && !d.copy) {
        d.copy = true;
        const t = e.touches[0];
        paint(t.clientX, t.clientY);
      }
    };
    // A long press would otherwise open the browser's link or text menu.
    const onContext = (e: Event) => {
      if (pending.current?.touch) e.preventDefault();
    };
    const finish = (e: PointerEvent, cancel: boolean) => {
      const p = pending.current;
      if (!p || e.pointerId !== p.pointer) return;
      clearTimeout(p.hold);
      pending.current = null;
      const d = dragRef.current;
      const over = cancel ? null : cellAt(e.clientX, e.clientY);
      stop();
      if (!d) return;
      justDragged.current = true;
      // A touch screen may send its click a little after the finger lifts.
      setTimeout(() => (justDragged.current = false), p.touch ? 400 : 0);
      if (!over) return;
      const target = { membershipId: over.dataset.member || null, date: over.dataset.date! };
      const s = draftShiftsRef.current.find((x) => x.id === d.id);
      if (!s) return;
      const copy = e.shiftKey || e.altKey || d.copy;
      if (!copy && s.membershipId === target.membershipId && shiftDate(s) === target.date) return;
      // Somebody who left or is suspended gets no more shifts.
      if (over.dataset.gone) return;
      push(
        copy
          ? {
              kind: "copy",
              id: s.id,
              membershipId: target.membershipId,
              date: target.date,
              newId: newShiftId(),
            }
          : { kind: "move", id: s.id, membershipId: target.membershipId, date: target.date },
      );
    };
    const onUp = (e: PointerEvent) => finish(e, false);
    const onCancel = (e: PointerEvent) => finish(e, true);
    const onKey = (e: KeyboardEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (e.key === "Shift" || e.key === "Alt") {
        d.copy = e.type === "keydown";
        const g = ghostRef.current;
        if (g) {
          g.textContent = `${d.label} · ${d.copy ? ghostText.current.copy : ghostText.current.move}`;
          g.dataset.copy = d.copy ? "true" : "false";
          markSource();
        }
      }
      if (e.key === "Escape") {
        clearTimeout(pending.current?.hold);
        pending.current = null;
        stop();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("touchstart", onTouch, { passive: false });
    window.addEventListener("touchmove", onTouch, { passive: false });
    window.addEventListener("contextmenu", onContext);
    return () => {
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("contextmenu", onContext);
      clearTimeout(pending.current?.hold);
      beginRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      stop();
    };
  }, [editable, push]);

  // ---- Derived figures ----
  const visiblePeople = people.filter(
    (p) =>
      (!types.size || types.has(p.employmentType ?? "none")) &&
      (!tagFilter.size || p.tagIds.some((id) => tagFilter.has(id))),
  );
  const byCell = useMemo(() => {
    const m = new Map<string, BoardShift[]>();
    for (const s of [...draft.shifts].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
      const k = dayKey(s.membershipId ?? "", shiftDate(s));
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [draft.shifts]);
  const hoursByPerson = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of draft.shifts)
      if (s.membershipId) m.set(s.membershipId, (m.get(s.membershipId) ?? 0) + hoursOf(s));
    return m;
  }, [draft.shifts]);
  const visibleIds = new Set(visiblePeople.map((p) => p.membershipId));
  const plannedByDay = (d: string) =>
    draft.shifts
      .filter((s) => s.membershipId && visibleIds.has(s.membershipId) && shiftDate(s) === d)
      .reduce((n, s) => n + hoursOf(s), 0);
  const leaveOn = (m: string, d: string) =>
    [...props.leave, ...draft.leave.map((l) => ({ ...l, label: l.typeName, approved: true }))].find(
      (l) => l.membershipId === m && l.from <= d && d <= l.to,
    );
  const names = new Map(everyone.map((p) => [p.membershipId, p.name]));
  const colourOf = new Map(props.departments.map((d) => [d.id, d.colour]));
  const deptName = new Map(props.departments.map((d) => [d.id, d.name]));
  const dayOptions = days.map((d) => ({ date: d.date, label: d.label }));
  const employmentTypes = [...new Set(people.map((p) => p.employmentType ?? "none"))];
  const personById = new Map(everyone.map((p) => [p.membershipId, p]));
  const tagName = new Map(props.tags.map((x) => [x.id, x]));
  const roles = [...new Set(people.map((p) => p.role).filter((r): r is string => !!r))].sort();
  const shiftGroups = [
    ...new Set(draft.shifts.map((s) => s.roleLabel).filter((r): r is string => !!r)),
  ].sort();
  // Each person's main shift group this week: the shift label with most hours.
  const mainGroup = (m: string) => {
    const by = new Map<string, number>();
    for (const s of draft.shifts)
      if (s.membershipId === m && s.roleLabel)
        by.set(s.roleLabel, (by.get(s.roleLabel) ?? 0) + hoursOf(s));
    return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  // Spotlight: highlights matching shifts and people, dims the rest.
  const [spotKind, spotId] = spotlight
    ? [spotlight.split(":")[0], spotlight.slice(spotlight.indexOf(":") + 1)]
    : ["", ""];
  const personLit = (p: BoardPerson) =>
    spotKind === "person"
      ? p.membershipId === spotId
      : spotKind === "role"
        ? p.role === spotId
        : spotKind === "tag"
          ? p.tagIds.includes(spotId)
          : spotKind === "dept"
            ? p.group === spotId
            : true;
  const shiftLit = (s: BoardShift) => {
    if (!spotKind) return true;
    if (spotKind === "dept") return s.departmentId === spotId;
    if (spotKind === "group") return s.roleLabel === spotId;
    const p = s.membershipId ? personById.get(s.membershipId) : undefined;
    return !!p && personLit(p);
  };
  const totals = {
    hours: round(
      draft.shifts
        .filter((s) => s.membershipId && visibleIds.has(s.membershipId))
        .reduce((n, s) => n + hoursOf(s), 0),
    ),
    target: round(visiblePeople.reduce((n, p) => n + Number(p.contracted ?? 0), 0)),
    shifts: draft.shifts.filter((s) => !s.membershipId || visibleIds.has(s.membershipId)).length,
    open: draft.shifts.filter((s) => !s.membershipId).length,
    people: new Set(
      draft.shifts
        .filter((s) => s.membershipId && visibleIds.has(s.membershipId))
        .map((s) => s.membershipId),
    ).size,
    drafts: draft.shifts.filter((s) => s.status === "draft").length,
    changed: draft.shifts.filter((s) => s.changed).length,
    training: round(
      draft.shifts
        .filter((s) => s.isTraining && s.membershipId)
        .reduce((n, s) => n + hoursOf(s), 0),
    ),
  };

  // ---- Pieces ----
  const chip = (s: BoardShift) => {
    const label = `${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`;
    const unsaved = draft.touched.has(s.id) || isNewId(s.id);
    const warnings = unsaved ? [] : (props.shiftWarnings[s.id] ?? []);
    const state = unsaved
      ? tb("unsaved")
      : s.status === "draft"
        ? t("draft")
        : s.changed
          ? tb("changed")
          : null;
    // The box shows the time only (FINAL-rota board); the job, department, state and any
    // warnings are in its title and its accessible name.
    const name = shiftName(label, [
      s.roleLabel,
      s.departmentId ? deptName.get(s.departmentId) : null,
      state,
      s.isTraining ? t("training.badge") : null,
      ...warnings,
    ]);
    const body = (
      <span className="flex items-center gap-1" aria-hidden>
        <span className="font-bold whitespace-nowrap tabular-nums">{label}</span>
        {s.isTraining ? (
          <GraduationCap className="block-mark block-mark-info text-info size-3.5 shrink-0" />
        ) : null}
        {warnings.length ? (
          <TriangleAlert className="block-mark text-warning size-3.5 shrink-0" />
        ) : null}
      </span>
    );
    const cls = cn(
      // From 768 px a solid block (`raised.css`); the tint and rings are for phones and paper.
      "block-3d block-cell dept-tint dept-edge block rounded-[6px] border border-transparent px-2.5 py-1.5 text-[13px]",
      deptClass(s.departmentId ? colourOf.get(s.departmentId) : null),
      s.status === "draft" && "block-3d-draft",
      s.changed && "block-3d-changed ring-warning ring-1",
      unsaved && "block-3d-unsaved ring-rota-mark ring-2",
      spotKind && (shiftLit(s) ? "block-3d-lit ring-primary ring-2" : "opacity-30"),
    );
    if (!editable)
      return (
        <div className={cls} title={name}>
          {body}
          <span className="sr-only">{name}</span>
        </div>
      );
    return (
      <div
        className="rota-chip"
        data-shift={s.id}
        onPointerDown={(e) => {
          if (e.button !== 0 || pending.current) return;
          const touch = e.pointerType === "touch";
          pending.current = {
            id: s.id,
            x: e.clientX,
            y: e.clientY,
            pointer: e.pointerId,
            touch,
            hold: touch ? setTimeout(() => beginRef.current?.(false), HOLD_MS) : undefined,
          };
        }}
      >
        {/* The box is the button: a click, tap, Enter or Space opens the shift menu. */}
        <ShiftMenu
          shiftId={s.id}
          date={shiftDate(s)}
          timeLabel={label}
          currentId={s.membershipId}
          people={personOptions}
          days={dayOptions}
          editHref={isNewId(s.id) || dirty ? null : `${props.shiftHref}/${s.id}?week=${props.week}`}
          onDraft={push}
          trigger={body}
          triggerLabel={name}
          triggerClassName={cn(
            cls,
            "text-foreground hover:text-foreground h-auto w-full cursor-grab justify-start print:block",
          )}
          canOpen={() => !justDragged.current}
        />
      </div>
    );
  };

  const cell = (p: BoardPerson, d: BoardDay) => {
    const k = dayKey(p.membershipId, d.date);
    const mine = byCell.get(k) ?? [];
    const leave = leaveOn(p.membershipId, d.date);
    // Owner decision M5: a leave block names its type, a request too ("Holiday leave (asked)").
    const leaveText = !leave
      ? ""
      : leave.approved
        ? leave.label || t("onLeave")
        : leave.label
          ? t("leaveTypeAsked", { type: leave.label })
          : t("leaveRequestedShort");
    const off = draft.daysOff.has(k);
    const busy = props.unavailable[k];
    const menu = (variant: "add" | "dots") => (
      <CellMenu
        variant={variant}
        membershipId={p.membershipId}
        name={p.name}
        date={d.date}
        dateLabel={d.label}
        hasShifts={mine.length > 0}
        dayOff={off}
        onLeave={!!leave?.approved}
        isSelf={p.isSelf}
        leaveTypes={props.leaveTypes}
        departments={props.plannable}
        defaultDepartment={p.defaultDepartment}
        requireDepartment={props.requireDepartment}
        onDraft={push}
        onRecordLeave={() => setLeaveFor({ membershipId: p.membershipId, date: d.date })}
      />
    );
    return (
      <td
        data-cell
        data-member={p.membershipId}
        data-date={d.date}
        data-gone={p.gone || undefined}
        className={cn(
          "rota-cell group relative",
          d.date === props.today && "bg-rota-today",
          leave?.approved && "bg-leave/8",
          busy && !leave && "rota-off bg-surface-muted/70",
        )}
      >
        <div className="flex flex-col gap-1">
          {off ? (
            <span className="bg-surface-muted text-muted-foreground block rounded-[8px] px-[9px] py-[7px] text-xs font-semibold">
              {t("quick.dayOff")}
            </span>
          ) : null}
          {mine.length > 1 ? (
            <Badge tone="accent" className="self-start text-[10px]">
              {t("split")}
            </Badge>
          ) : null}
          {leave && editable && "id" in leave && leave.id ? (
            <LeaveMenu
              label={leaveText}
              name={p.name}
              dateLabel={d.label}
              onDelete={() => removeLeave(leave.id!)}
            />
          ) : leave ? (
            <Badge
              tone={leave.approved ? "leave" : "neutral"}
              className="w-full justify-center truncate text-[11px]"
            >
              {leaveText}
            </Badge>
          ) : null}
          {manager && busy ? (
            <span className="text-muted-foreground block truncate text-[10px]" title={busy}>
              {busy}
            </span>
          ) : null}
          {mine.map((s) => (
            <Fragment key={s.id}>{chip(s)}</Fragment>
          ))}
          {editable && !p.gone ? (
            // The cell's controls float over it (shown on hover or focus), so rows keep the
            // board's height (FINAL-rota).
            mine.length || off || leave ? (
              <div className="cell-dots absolute right-0.5 bottom-0.5">{menu("dots")}</div>
            ) : (
              // An empty cell: add a shift, mark a day off in one click, or more.
              <div className="absolute inset-0.5 flex flex-col justify-center gap-0.5">
                {menu("add")}
                <div className="flex gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      push({
                        kind: "dayOff",
                        membershipId: p.membershipId,
                        date: d.date,
                        off: true,
                      })
                    }
                    aria-label={tb("dayOffLabel", { name: p.name, date: d.label })}
                    className="rota-icon-btn rota-reveal h-6 w-auto flex-1 text-[11px] font-medium"
                  >
                    {t("quick.dayOff")}
                  </button>
                  {menu("dots")}
                </div>
              </div>
            )
          ) : null}
        </div>
      </td>
    );
  };

  // ---- Changing the person on a row, and adding people to the board ----
  const groupTitle = (g: string) => deptName.get(g) ?? tb("person.noDepartment");
  const candidateNote = (m: string) => {
    const h = round(hoursByPerson.get(m) ?? 0);
    const away = days.some((d) => leaveOn(m, d.date)?.approved);
    return [tb("person.hours", { n: h }), away ? tb("person.leaveThisWeek") : null]
      .filter(Boolean)
      .join(" · ");
  };
  const asCandidate = (p: BoardPerson) => ({
    membershipId: p.membershipId,
    name: p.name,
    role: p.role,
    note: candidateNote(p.membershipId),
  });
  type Groups = { title: string; people: ReturnType<typeof asCandidate>[] }[];
  /** The latest lists and actions, read when a menu opens (rows may be drawn earlier). */
  const latest = useRef<{
    swap: (p: BoardPerson) => Groups;
    add: () => Groups;
    swapTo: (p: BoardPerson, to: string) => void;
  } | null>(null);
  const swapPerson = (p: BoardPerson, to: string) => {
    const theirs = draft.shifts.filter((s) => s.membershipId === p.membershipId);
    if (!theirs.length) return;
    push({
      kind: "batch",
      ops: theirs.map((s) => ({ kind: "assign" as const, id: s.id, membershipId: to })),
    });
    if (!people.some((x) => x.membershipId === to)) setAdded((a) => [...a, to]);
    notice?.(tb("person.changed", { n: theirs.length, from: p.name, to: names.get(to) ?? "" }));
  };
  useEffect(() => {
    latest.current = {
      // The person's department first, then (for managers of every department) everyone else.
      swap: (p) => {
        const pool = everyone.filter((x) => x.membershipId !== p.membershipId && !x.gone);
        const team = pool.filter((x) => x.group === p.group);
        const rest = props.requireDepartment ? [] : pool.filter((x) => x.group !== p.group);
        return [
          { title: groupTitle(p.group), people: team.map(asCandidate) },
          { title: tb("person.everyoneElse"), people: rest.map(asCandidate) },
        ];
      },
      // Everyone not on the board yet, by department.
      add: () => {
        const shown = new Set(people.map((x) => x.membershipId));
        const pool = everyone.filter((x) => !shown.has(x.membershipId));
        return [...new Set(pool.map((x) => x.group))]
          .sort((a, b) => groupTitle(a).localeCompare(groupTitle(b), "en-GB"))
          .map((g) => ({
            title: groupTitle(g),
            people: pool.filter((x) => x.group === g).map(asCandidate),
          }));
      },
      swapTo: swapPerson,
    };
  });
  const addPerson = (id: string) => setAdded((a) => (a.includes(id) ? a : [...a, id]));

  const personHeader = (p: BoardPerson) => {
    const hours = round(hoursByPerson.get(p.membershipId) ?? 0);
    const of = Number(p.contracted ?? 0);
    const warn = props.personWarnings[p.membershipId] ?? [];
    const tags = p.tagIds.map((id) => tagName.get(id)?.name).filter((x): x is string => !!x);
    // Name and job on the board; hours, tags and warnings in the title (hours also in the
    // Hours column, warnings also as the mark beside the name).
    const extra = [
      of ? t("hoursOf", { n: hours, of }) : t("hours", { n: hours }),
      ...tags,
      ...warn,
    ].join("\n");
    return (
      <th
        scope="row"
        title={extra}
        className={cn(
          deptClass(colourOf.get(p.group) ?? null),
          "dept-tab-side border-border bg-surface dept-edge sticky left-0 z-10 w-56 min-w-56 border-r border-b p-2 pl-3 text-left align-middle font-normal",
          p.isSelf && "bg-rota-today",
          spotKind && !personLit(p) && "text-muted-foreground",
        )}
      >
        <span className="flex min-w-0 items-center gap-1">
          {editable ? (
            <PersonMenu
              name={p.name}
              shiftCount={draft.shifts.filter((s) => s.membershipId === p.membershipId).length}
              candidates={() => latest.current?.swap(p) ?? []}
              onPick={(to) => latest.current?.swapTo(p, to)}
            />
          ) : (
            <span className="block truncate text-sm font-bold">{p.name}</span>
          )}
          {warn.length ? (
            <span className="text-warning shrink-0" title={warn.join("\n")}>
              <TriangleAlert className="size-3.5" aria-hidden />
              <span className="sr-only">{warn.join(". ")}</span>
            </span>
          ) : null}
        </span>
        {p.role ? (
          <span className="text-muted-foreground block truncate text-xs">{p.role}</span>
        ) : null}
        {tags.length ? <span className="sr-only">{tags.join(", ")}</span> : null}
      </th>
    );
  };

  /** The person's week hours (the Hours column), with their contract when known. */
  const hoursCell = (p: BoardPerson) => {
    const hours = round(hoursByPerson.get(p.membershipId) ?? 0);
    const of = Number(p.contracted ?? 0);
    return (
      <td
        className="rota-hours border-border border-b px-3 py-2 align-middle"
        title={of ? tb("hoursOfShort", { of }) : undefined}
      >
        <span
          className={cn(
            "block text-sm font-bold tabular-nums",
            of > 0 && hours > of && "text-warning",
          )}
        >
          {tb("hoursCell", { n: hours })}
        </span>
        {of ? <span className="sr-only">{tb("hoursOfShort", { of })}</span> : null}
      </td>
    );
  };

  // Each row is only drawn again when something in it changes (its shifts, days
  // off, leave or hours) or something every row uses changes (rowCtx). Keeps
  // edits quick on large rotas.
  const rowSig = (p: BoardPerson) => {
    const parts: unknown[] = [
      p.name,
      p.role,
      p.contracted,
      p.group,
      p.tagIds.join(","),
      round(hoursByPerson.get(p.membershipId) ?? 0),
    ];
    for (const d of days) {
      const k = dayKey(p.membershipId, d.date);
      const l = leaveOn(p.membershipId, d.date);
      parts.push(draft.daysOff.has(k), l ? `${l.label}|${l.approved}` : "");
      for (const x of byCell.get(k) ?? [])
        parts.push(
          x.id,
          x.startsAt,
          x.endsAt,
          x.breakMinutes,
          x.departmentId,
          x.roleLabel,
          x.status,
          x.changed,
          x.isTraining,
          draft.touched.has(x.id),
        );
    }
    return parts.join("\u0001");
  };
  const rowCtx = useMemo(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a token: rows redraw when these change
    [props, editable, spotlight, dirty, personOptions, t, tb],
  );

  const groups =
    props.group === "role" || props.group === "shiftGroup"
      ? (() => {
          const keyOf = (p: BoardPerson) =>
            props.group === "role" ? p.role : mainGroup(p.membershipId);
          const keys = [...new Set(visiblePeople.map(keyOf))].sort((a, b) =>
            a === null ? 1 : b === null ? -1 : a.localeCompare(b),
          );
          return keys.map((k) => ({
            id: k ?? "none",
            name: k ?? (props.group === "role" ? tb("group.noRole") : tb("group.noShiftGroup")),
            colour: "slate",
            kind: "",
            spa: false,
            people: visiblePeople.filter((p) => keyOf(p) === k),
          }));
        })()
      : props.group === "department"
        ? [
            ...props.departments,
            { id: "none", name: t("view.noDepartment"), colour: "slate", kind: "", spa: false },
          ]
            .map((g) => ({ ...g, people: visiblePeople.filter((p) => p.group === g.id) }))
            .filter((g) => g.people.length)
        : [{ id: "all", name: "", colour: "", kind: "", spa: false, people: visiblePeople }];

  const openRow = (
    <tr className="bg-surface-muted/40">
      <th
        scope="row"
        className="border-border bg-surface-muted sticky left-0 z-10 border-r border-b p-2 text-left align-top text-sm font-semibold"
      >
        {t("openShifts")}
        <span className="text-muted-foreground block text-[11px] font-normal">
          {tb("openCount", { n: totals.open })}
        </span>
      </th>
      {days.map((d) => (
        <td
          key={d.date}
          data-cell
          data-member=""
          data-date={d.date}
          className="border-border rota-drop border-r border-b p-1 align-top"
        >
          <div className="flex flex-col gap-1">
            {(byCell.get(dayKey("", d.date)) ?? []).map((s) => (
              <div key={s.id} className="flex flex-col gap-1">
                {chip(s)}
                {!draft.touched.has(s.id) ? props.openShiftExtras?.[s.id] : null}
              </div>
            ))}
          </div>
        </td>
      ))}
      <td className="border-border border-b" />
    </tr>
  );

  // Staff only ever see published shifts, so the planning states are for managers.
  const legend: [string, string][] = [
    ["block-3d block-3d-small dept-slate dept-tint border-border border", tb("key.shift")],
    ...(manager
      ? ([
          [
            "block-3d block-3d-small block-3d-draft dept-slate border-border border border-dashed",
            tb("key.draft"),
          ],
          [
            "block-3d block-3d-small block-3d-changed dept-slate border-border border ring-1 ring-warning",
            tb("key.changed"),
          ],
          [
            "block-3d block-3d-small block-3d-unsaved dept-slate border-border border ring-2 ring-rota-mark",
            tb("key.unsaved"),
          ],
        ] as [string, string][])
      : []),
    ["bg-surface-muted border border-border", tb("key.open")],
    ["bg-leave/25", tb("key.leave")],
    ["rota-off bg-surface-muted/70 border border-border", tb("key.unavailable")],
    ["bg-info print:bg-info/20", tb("key.training")], // the cap's own colour,
  ];

  // ---- Day header extras: opening hours, events, forecast, comments ----
  // ---- Stats view: one row per person, from the draft ----
  const statsTable = () => {
    const rows = visiblePeople.map((p) => {
      const mine = draft.shifts.filter((x) => x.membershipId === p.membershipId);
      const hours = round(mine.reduce((n, x) => n + hoursOf(x), 0));
      const of = Number(p.contracted ?? 0);
      const daysWorked = new Set(mine.map(shiftDate)).size;
      const lates = mine.filter(
        (x) =>
          Number(hhmm(x.endsAt).slice(0, 2)) >= 23 ||
          shiftDate({ startsAt: x.endsAt }) !== shiftDate(x),
      ).length;
      const training = round(mine.filter((x) => x.isTraining).reduce((n, x) => n + hoursOf(x), 0));
      const off = days.filter((d) => draft.daysOff.has(dayKey(p.membershipId, d.date))).length;
      const onLeave = days.filter((d) => leaveOn(p.membershipId, d.date)?.approved).length;
      return {
        p,
        shifts: mine.length,
        hours,
        of,
        diff: of ? round(hours - of) : null,
        daysWorked,
        lates,
        training,
        off,
        onLeave,
        warnings: (props.personWarnings[p.membershipId] ?? []).length,
      };
    });
    const head = [
      tb("statsView.person"),
      tb("statsView.shifts"),
      tb("statsView.hours"),
      tb("statsView.contracted"),
      tb("statsView.difference"),
      tb("statsView.days"),
      tb("statsView.lates"),
      tb("statsView.training"),
      tb("statsView.daysOff"),
      tb("statsView.leave"),
      tb("statsView.warnings"),
    ];
    return (
      <div
        role="region"
        aria-label={tb("statsView.caption")}
        tabIndex={0}
        className="rota-shape bg-surface shadow-card relative min-w-0 flex-1 overflow-x-auto rounded-(--radius-box) border border-(--card-edge)"
      >
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">{tb("statsView.caption")}</caption>
          <thead>
            <tr className="border-border border-b text-left text-xs">
              {head.map((h, i) => (
                <th key={h} scope="col" className={cn("p-2", i > 0 && "text-right")}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.p.membershipId}
                className={cn(
                  "border-border border-b",
                  spotKind && !personLit(r.p) && "opacity-40",
                )}
              >
                <th scope="row" className="p-2 text-left font-semibold">
                  {r.p.name}
                  {r.p.role ? (
                    <span className="text-muted-foreground block text-xs font-normal">
                      {r.p.role}
                    </span>
                  ) : null}
                </th>
                <td className="p-2 text-right tabular-nums">{r.shifts}</td>
                <td className="p-2 text-right tabular-nums">{r.hours}</td>
                <td className="p-2 text-right tabular-nums">{r.of || "–"}</td>
                <td
                  className={cn(
                    "p-2 text-right tabular-nums",
                    r.diff !== null && r.diff > 0 && "text-warning font-semibold",
                  )}
                >
                  {r.diff === null ? "–" : r.diff > 0 ? `+${r.diff}` : r.diff}
                </td>
                <td className="p-2 text-right tabular-nums">{r.daysWorked}</td>
                <td className="p-2 text-right tabular-nums">{r.lates}</td>
                <td className="p-2 text-right tabular-nums">{r.training || "–"}</td>
                <td className="p-2 text-right tabular-nums">{r.off}</td>
                <td className="p-2 text-right tabular-nums">{r.onLeave}</td>
                <td
                  className={cn(
                    "p-2 text-right tabular-nums",
                    r.warnings && "text-warning font-semibold",
                  )}
                >
                  {r.warnings}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="text-xs font-semibold">
              <th scope="row" className="p-2 text-left">
                {tb("statsView.total")}
              </th>
              <td className="p-2 text-right tabular-nums">
                {rows.reduce((n, r) => n + r.shifts, 0)}
              </td>
              <td className="p-2 text-right tabular-nums">
                {round(rows.reduce((n, r) => n + r.hours, 0))}
              </td>
              <td className="p-2 text-right tabular-nums">
                {round(rows.reduce((n, r) => n + r.of, 0))}
              </td>
              <td colSpan={7} />
            </tr>
          </tfoot>
        </table>
        <p className="text-muted-foreground p-2 text-xs">{tb("statsView.hint")}</p>
      </div>
    );
  };

  const pub = props.publish;
  const toPublish = pub ? pub.drafts + pub.changed + pub.removed : 0;
  const publish = publishButton({
    toPublish,
    published: pub?.published ?? 0,
    dirty,
    locked: props.locked,
  });
  const revert = () => {
    if (!pub || !confirm(tb("revertConfirm", pub))) return;
    startRevert(async () => {
      const r = await keep(
        () =>
          revertRotaWeek({
            orgSlug: props.orgSlug,
            locationId: props.locationId,
            week: props.week,
          }),
        { repeatable: true },
      );
      if (r.message) notice?.(r.message);
      // Without a connection a refresh would leave the page.
      if (!r.retry) router.refresh();
    });
  };
  const toggleLock = () => {
    if (!confirm(props.locked ? tb("lock.unlockConfirm") : tb("lock.lockConfirm"))) return;
    startLock(async () => {
      const r = await keep(
        () =>
          setWeekLock({
            orgSlug: props.orgSlug,
            locationId: props.locationId,
            week: props.week,
            lock: !props.locked,
          }),
        { repeatable: true },
      );
      if (r.message) notice?.(r.message);
      // Without a connection a refresh would leave the page.
      if (!r.retry) router.refresh();
    });
  };
  /** Opens a panel under the board (Add a shift, Templates) from the tools bar. */
  const openPanel = (id: string) => {
    const el = document.getElementById(id);
    if (el instanceof HTMLDetailsElement) el.open = true;
  };

  // The week's main actions, beside Previous and Next (rota managers only).
  const planActions =
    manager && pub ? (
      <>
        {editable ? (
          <button
            type="button"
            className={cn(
              headButton,
              "bg-primary/15 hover:bg-primary/20 border-transparent shadow-none",
            )}
            onClick={() => setBuilding(true)}
          >
            {tb("build")}
          </button>
        ) : null}
        <Button
          type="button"
          // The week's main button, in the size of the ones beside it.
          className="rounded-[10px] px-4 text-sm sm:h-10"
          disabled={dirty || toPublish === 0 || props.locked}
          aria-describedby={publish.wait ? "publish-wait" : undefined}
          title={toPublish && !publish.wait ? tb("changesBadge", { n: toPublish }) : undefined}
          onClick={() => setPublishing(true)}
        >
          {publish.label === "publish" ? tb("publishRota") : t("allPublished")}
        </Button>
      </>
    ) : null;
  // The rest of this week's actions, in the More menu.
  const weekItems = manager ? (
    <MoreSection title={t("view.moreWeek")}>
      {editable && props.leaveTypes.length ? (
        <button
          type="button"
          className={moreItem}
          onClick={() =>
            setLeaveFor({
              date: days.some((d) => d.date === props.today) ? props.today : days[0].date,
            })
          }
        >
          <Plane aria-hidden />
          {tb("recordLeave")}
        </button>
      ) : null}
      {pub && toPublish > 0 ? (
        <button
          type="button"
          className={moreItem}
          disabled={dirty || reverting || props.locked}
          title={dirty ? tb("saveFirst") : undefined}
          onClick={revert}
        >
          <RotateCcw aria-hidden />
          {tb("revert")}
        </button>
      ) : null}
      {props.canLock ? (
        <button
          type="button"
          className={moreItem}
          disabled={dirty || locking}
          title={dirty ? tb("saveFirst") : undefined}
          onClick={toggleLock}
        >
          {props.locked ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
          {props.locked ? tb("lock.unlock") : tb("lock.lock")}
        </button>
      ) : null}
      <button
        type="button"
        className={moreItem}
        onClick={() => {
          setMode("grid");
          setFull(true);
        }}
      >
        <Maximize2 aria-hidden />
        {tb("fullScreen")}
      </button>
    </MoreSection>
  ) : null;
  const keyItems = (
    <>
      {legend.map(([cls, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span
            className={cn("rota-shape inline-block size-3.5 shrink-0 rounded-sm", cls)}
            aria-hidden
          />
          {label}
        </span>
      ))}
      {props.departments.map((d) => (
        <span key={d.id} className={cn(deptClass(d.colour), "flex items-center gap-1.5")}>
          <span
            className="block-dot dept-swatch inline-block size-3 shrink-0 rounded-full"
            aria-hidden
          />
          <span className="dept-ink font-medium print:font-normal">{d.name}</span>
        </span>
      ))}
    </>
  );
  const barLink =
    "text-primary flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline sm:min-h-9 [&_svg]:size-4";

  // Notices as small buttons beside the week line (owner, 15/12/2026).
  const busyNotice =
    props.head?.busy && props.head.busyLabel ? (
      <NoticeButton icon={CalendarClock} label={props.head.busyLabel} tone="warning">
        <p className="text-sm">
          <strong className="font-bold">{tb("busy.title")}</strong> {props.head.busy}
        </p>
        {editable ? (
          <button
            type="button"
            onClick={() => {
              if (props.head?.busyDay)
                window.dispatchEvent(
                  new CustomEvent(ADD_SHIFT_DAY, { detail: props.head.busyDay }),
                );
              openPanel("add-shift");
              document.getElementById("add-shift")?.scrollIntoView({ block: "start" });
            }}
            className="text-warning flex min-h-11 items-center gap-1 self-start text-sm font-bold hover:underline sm:min-h-9"
          >
            {tb("busy.addShift")}
            <span aria-hidden>→</span>
          </button>
        ) : null}
      </NoticeButton>
    ) : null;
  const lockNotice =
    manager && props.locked ? (
      <NoticeButton icon={Lock} label={tb("notices.locked")} tone="danger">
        <p role="status" className="text-sm">
          {props.canLock ? tb("lock.noticeCanUnlock") : tb("lock.notice")}
        </p>
      </NoticeButton>
    ) : null;
  const headNotices =
    busyNotice || lockNotice || props.head?.notices ? (
      <>
        {busyNotice}
        {props.head?.notices}
        {lockNotice}
      </>
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      {props.head ? (
        <RotaHead
          title={props.head.title}
          line={props.head.line}
          actions={
            <>
              {props.head.nav}
              {planActions}
              {props.head.print}
              <MoreMenu
                label={props.head.moreLabel}
                summaryClassName={cn(headButton, "w-full list-none sm:w-auto")}
              >
                {weekItems}
                {props.head.more}
              </MoreMenu>
            </>
          }
          hint={
            manager && pub && publish.wait ? (
              <span id="publish-wait">{tb(`wait.${publish.wait}`)}</span>
            ) : undefined
          }
          departments={props.head.departments}
          notices={headNotices}
        />
      ) : null}
      {/* The key prints with the board; on screen it is in the tools bar. */}
      <div className="hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs print:flex" aria-hidden>
        {keyItems}
      </div>

      <div
        className={cn(
          "flex flex-col gap-3 lg:flex-row lg:items-start",
          full && "bg-background fixed inset-0 z-40 overflow-auto p-3 pb-24 lg:flex-wrap",
        )}
      >
        {full ? (
          <div className="flex w-full justify-end">
            <Button
              size="sm"
              className="h-11 sm:h-9"
              variant="secondary"
              onClick={() => setFull(false)}
            >
              <Minimize2 aria-hidden />
              {tb("exitFullScreen")}
            </Button>
          </div>
        ) : null}
        {mode === "stats" ? statsTable() : null}
        {/* Desktop and tablet: the grid */}
        <div
          className={cn(
            "rota-raised bg-surface shadow-card isolate hidden min-w-0 flex-1 rounded-(--radius-box) border border-(--card-edge)",
            mode === "grid" && "md:block",
          )}
          data-raised="plain"
        >
          <div
            // Somebody who only reads the rota has nothing to tab to inside: the arrow keys scroll it.
            role="region"
            aria-label={t("gridCaption")}
            tabIndex={0}
            className={cn(
              // relative: hidden screen-reader text inside the grid is placed against this box,
              // not the page, so it cannot make the page taller than its content.
              "rota-shape bg-surface relative overflow-auto focus-visible:-outline-offset-2",
              full
                ? "max-h-[calc(100dvh-4.5rem)]"
                : // The grid shows from 768 px, where there is no phone bar: the 80 px top bar
                  // and a 16 px margin.
                  "max-h-[calc(100dvh-6rem)]",
            )}
          >
            <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0 text-sm">
              <caption className="sr-only">{t("gridCaption")}</caption>
              <thead>
                <tr className="rota-head-row">
                  <th
                    scope="col"
                    className="border-border sticky top-0 left-0 z-30 w-56 border-b bg-(--rota-head) px-3 py-3 text-left align-middle text-sm font-bold"
                  >
                    {tb("team")}
                    <span className="sr-only">
                      {" "}
                      {tb("peopleShown", { n: visiblePeople.length })}
                    </span>
                  </th>
                  {days.map((d) => {
                    const planned = round(plannedByDay(d.date));
                    const target = round(props.targetHours[d.date] ?? 0);
                    const info = props.dayInfo[d.date];
                    // The heading shows the day only (FINAL-rota board); opening hours, the
                    // forecast and planned hours are in its title.
                    const hint = [
                      info?.hours,
                      manager && info?.covers !== null && info?.covers !== undefined
                        ? tb("forecast", { covers: info.covers })
                        : null,
                      target
                        ? tb("dayHours", { planned, target })
                        : tb("dayHoursNoTarget", { planned }),
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <th
                        key={d.date}
                        scope="col"
                        title={hint}
                        className={cn(
                          // Top-aligned so the day and its weather sit on one line across the
                          // week, whether or not a day has comments or events under it.
                          "border-border sticky top-0 z-20 border-b bg-(--rota-head) px-2 py-3 text-left align-top text-sm font-bold xl:px-3",
                          d.date === props.today && "text-accent-text",
                        )}
                      >
                        {/* The weather sits beside the day, or under it when the column is too
                            narrow for both (laptops and tablets), so nothing is cut off. */}
                        <span className="@container/day block">
                          <span className="flex items-center justify-between gap-1.5 whitespace-nowrap @max-[126px]/day:flex-col @max-[126px]/day:items-start">
                            <span>{d.short ?? d.label}</span>
                            {props.weather ? (
                              <DayWeather weather={props.weather.days[d.date] ?? null} />
                            ) : null}
                          </span>
                        </span>
                        {props.bankHolidays[d.date] ? (
                          <Badge
                            tone="accent"
                            className="mt-0.5 block max-w-full truncate text-[10px]"
                          >
                            {props.bankHolidays[d.date]}
                          </Badge>
                        ) : null}
                        {info?.events.length || (manager && info?.comments) ? (
                          <span className="mt-0.5 flex flex-col gap-0.5 font-normal">
                            {info.events.map((e, i) => (
                              <Badge
                                key={i}
                                tone={e.kind === "blackout" ? "danger" : "info"}
                                className="block max-w-full truncate text-[10px]"
                                title={e.name}
                              >
                                {e.kind === "blackout"
                                  ? tb("blackoutShort", { name: e.name })
                                  : e.name}
                              </Badge>
                            ))}
                            {manager && info.comments && props.weekPlanHref ? (
                              <a
                                href={`${props.weekPlanHref}#comments`}
                                className="text-primary flex items-center gap-1 text-[11px] hover:underline"
                              >
                                <MessageSquare className="size-3" aria-hidden />
                                {tb("comments", { n: info.comments })}
                              </a>
                            ) : null}
                          </span>
                        ) : null}
                      </th>
                    );
                  })}
                  <th
                    scope="col"
                    className="border-border sticky top-0 z-20 w-24 border-b bg-(--rota-head) px-3 py-3 text-left align-middle text-sm font-bold"
                  >
                    {tb("hoursColumn")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.guests ? (
                  <tr>
                    <th
                      scope="row"
                      className="border-border bg-surface sticky left-0 z-10 border-r border-b p-2 pl-3 text-left align-top"
                    >
                      <span className="block text-sm font-bold">{tb("guests.title")}</span>
                      <span className="text-muted-foreground mt-0.5 block text-[11px] leading-snug font-normal">
                        {props.guests.limited?.note ?? tb("guests.hint")}
                      </span>
                    </th>
                    {days.map((d) => {
                      const g = props.guests?.days[d.date];
                      return (
                        <td key={d.date} className="border-border border-r border-b p-2 align-top">
                          <ul className="flex flex-col gap-1 text-xs">
                            {MEALS.map((m) => (
                              <li key={m} className="flex items-center gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    "grid size-[18px] shrink-0 place-items-center rounded-[5px] border text-[10px] font-extrabold",
                                    MEAL_BADGE[m],
                                  )}
                                >
                                  {tb(`guests.letter.${m}`)}
                                </span>
                                <span className="text-muted-foreground min-w-0 flex-1 truncate">
                                  {tb(`guests.${m}`)}
                                </span>
                                {g?.[m] === null || g?.[m] === undefined ? (
                                  // A dash, so the meal's name fits; the week's cell says it in words.
                                  <span
                                    className="text-muted-foreground"
                                    title={props.guests?.limited?.cell ?? tb("guests.noData")}
                                  >
                                    <span aria-hidden="true">–</span>
                                    <span className="sr-only">
                                      {props.guests?.limited?.cell ?? tb("guests.noData")}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="font-bold tabular-nums">{g[m]}</span>
                                )}
                              </li>
                            ))}
                          </ul>
                          {(props.guests?.events[d.date] ?? []).map((e, i) => (
                            <div
                              key={i}
                              className="border-warning/40 bg-warning-tint text-warning mt-1.5 rounded-md border px-1.5 py-1 text-[11px] leading-tight"
                            >
                              <span className="block truncate font-bold" title={e.name}>
                                <span aria-hidden="true">★ </span>
                                <span className="sr-only">{tb("guests.event")} </span>
                                {e.name}
                              </span>
                              <span className="block">
                                {tb("guests.eventLine", { guests: e.guests, time: e.time })}
                              </span>
                            </div>
                          ))}
                        </td>
                      );
                    })}
                    <td className="border-border border-b p-2 align-top">
                      <span className="text-muted-foreground block text-xs">
                        {tb("guests.week")}
                      </span>
                      <span className="block text-sm font-bold whitespace-nowrap">
                        {props.guests.weekDinners === null
                          ? (props.guests.limited?.cell ?? tb("guests.noData"))
                          : tb("guests.dinners", { n: props.guests.weekDinners })}
                      </span>
                    </td>
                  </tr>
                ) : null}
                {/* Cover and "on during" counts: shown with Totals and filters (FINAL-rota). */}
                {props.coverCells && statsOpen ? (
                  <tr>
                    <th
                      scope="row"
                      className="border-border bg-surface sticky left-0 z-10 border-r border-b p-2 text-left align-top text-xs font-semibold"
                    >
                      {t("cover.title")}
                    </th>
                    {days.map((d) => (
                      <td key={d.date} className="border-border border-r border-b p-1 align-top">
                        {props.coverCells?.[d.date]}
                      </td>
                    ))}
                    <td className="border-border border-b" />
                  </tr>
                ) : null}
                {/* Shown when there are open shifts (FINAL-rota board). */}
                {totals.open ? openRow : null}
                {props.group === "stacked" ? (
                  <tr>
                    <th
                      scope="row"
                      className="border-border bg-surface sticky left-0 z-10 border-r border-b p-2 text-left align-top text-sm font-semibold"
                    >
                      {t("view.everyone")}
                    </th>
                    {days.map((d) => (
                      <td key={d.date} className="border-border border-r border-b p-1 align-top">
                        <div className="flex flex-col gap-1">
                          {draft.shifts
                            .filter(
                              (s) =>
                                s.membershipId &&
                                visibleIds.has(s.membershipId) &&
                                shiftDate(s) === d.date,
                            )
                            .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                            .map((s) => (
                              <div key={s.id}>
                                <span className="block truncate text-[11px] font-semibold">
                                  {names.get(s.membershipId ?? "") ?? t("someone")}
                                </span>
                                {chip(s)}
                              </div>
                            ))}
                        </div>
                      </td>
                    ))}
                    <td className="border-border border-b" />
                  </tr>
                ) : (
                  groups.map((g) => (
                    <Fragment key={g.id}>
                      {g.name ? (
                        <tr>
                          <th
                            colSpan={days.length + 2}
                            scope="rowgroup"
                            className={cn(
                              deptClass(g.colour),
                              "dept-tab-row border-border bg-surface-muted/60 dept-band sticky left-0 border-b p-2 pl-3 text-left",
                            )}
                          >
                            <span className="dept-tab flex items-center gap-2 text-xs font-semibold">
                              <span className="dept-swatch size-3 rounded-[3px]" aria-hidden />
                              <span className="dept-tab-icon hidden" aria-hidden>
                                <DepartmentIcon kind={g.kind} spa={g.spa} />
                              </span>
                              <span className="dept-ink font-bold tracking-wide uppercase print:font-semibold print:tracking-normal print:normal-case">
                                {tb(
                                  "groupLine",
                                  groupLine(
                                    g.name,
                                    g.people.length,
                                    g.people.reduce(
                                      (n, p) => n + (hoursByPerson.get(p.membershipId) ?? 0),
                                      0,
                                    ),
                                  ),
                                )}
                              </span>
                            </span>
                          </th>
                        </tr>
                      ) : null}
                      {g.people.map((p) => (
                        <BoardRow
                          key={p.membershipId}
                          sig={rowSig(p)}
                          ctx={rowCtx}
                          render={() => (
                            <>
                              {personHeader(p)}
                              {days.map((d) => (
                                <Fragment key={d.date}>{cell(p, d)}</Fragment>
                              ))}
                              {hoursCell(p)}
                            </>
                          )}
                        />
                      ))}
                    </Fragment>
                  ))
                )}
                {editable && props.others.length ? (
                  <tr>
                    <th
                      scope="row"
                      className="border-border bg-surface sticky left-0 z-10 border-r border-b p-1 text-left"
                    >
                      <AddPersonMenu
                        candidates={() => latest.current?.add() ?? []}
                        onPick={addPerson}
                      />
                    </th>
                    <td colSpan={days.length + 1} className="border-border border-b" />
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>

        {/* Phones: one day at a time, with the same draft and menus */}
        {narrow ? (
          <div className={cn("flex flex-col gap-3 md:hidden", mode === "stats" && "hidden")}>
            {days.map((d) => {
              const dayShifts = draft.shifts
                .filter(
                  (s) =>
                    shiftDate(s) === d.date && (!s.membershipId || visibleIds.has(s.membershipId)),
                )
                .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
              return (
                <section
                  key={d.date}
                  className="rota-shape bg-surface shadow-card rounded-(--radius-box) border border-(--card-edge) p-3"
                >
                  <h2
                    className={cn(
                      "mb-2 text-sm font-semibold",
                      d.date === props.today && "text-accent-text",
                    )}
                  >
                    {d.long}
                    {props.weather?.days[d.date] ? (
                      <DayWeather
                        weather={props.weather.days[d.date]}
                        className="ml-2 align-middle"
                      />
                    ) : null}
                    <span className="text-muted-foreground ml-2 text-xs font-normal tabular-nums">
                      {props.targetHours[d.date]
                        ? tb("dayHours", {
                            planned: round(plannedByDay(d.date)),
                            target: round(props.targetHours[d.date]),
                          })
                        : tb("dayHoursNoTarget", { planned: round(plannedByDay(d.date)) })}
                    </span>
                  </h2>
                  {props.dayHeaderExtras?.[d.date] ? (
                    <div className="-mt-1 mb-2">{props.dayHeaderExtras[d.date]}</div>
                  ) : null}
                  {dayShifts.length === 0 ? (
                    <p className="text-muted-foreground text-sm">{t("noShiftsDay")}</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {dayShifts.map((s) => (
                        <li key={s.id} className="flex items-start gap-3">
                          <span className="w-28 shrink-0 pt-1 text-sm font-medium">
                            {s.membershipId
                              ? (names.get(s.membershipId) ?? t("someone"))
                              : t("openShift")}
                          </span>
                          <div className="min-w-0 flex-1">
                            {chip(s)}
                            {!s.membershipId && !draft.touched.has(s.id)
                              ? props.openShiftExtras?.[s.id]
                              : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* The tools bar under the table (FINAL-rota board): nothing from before is lost. */}
      <section
        aria-label={tb("toolsBar")}
        className="bg-surface shadow-card flex flex-wrap items-center gap-x-5 gap-y-2 rounded-(--radius-box) border border-(--card-edge) px-3 py-2 text-sm print:hidden"
      >
        {manager ? (
          <div
            className="border-border flex overflow-hidden rounded-full border"
            role="group"
            aria-label={tb("mode.label")}
          >
            {(
              [
                ["grid", LayoutGrid],
                ["stats", BarChart3],
              ] as const
            ).map(([m, Icon]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  "flex h-11 items-center gap-1.5 px-3 text-sm font-semibold sm:h-8",
                  mode === m ? "bg-primary text-primary-foreground" : "hover:bg-surface-muted",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {tb(`mode.${m}`)}
              </button>
            ))}
          </div>
        ) : null}
        {manager ? (
          <div className="flex items-center gap-2">
            <label
              htmlFor="rota-spotlight"
              className="flex items-center gap-1 text-sm font-medium whitespace-nowrap"
            >
              <Crosshair className="size-4" aria-hidden />
              {tb("spotlight.label")}
            </label>
            <select
              data-controlled={spotlight}
              id="rota-spotlight"
              value={spotlight}
              onChange={(e) => setSpotlight(e.target.value)}
              className="border-border bg-surface h-11 w-48 rounded-md border px-2 text-base sm:h-8 sm:text-sm"
            >
              <option value="">{tb("spotlight.none")}</option>
              <optgroup label={tb("spotlight.people")}>
                {people.map((p) => (
                  <option key={p.membershipId} value={`person:${p.membershipId}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
              {roles.length ? (
                <optgroup label={tb("spotlight.roles")}>
                  {roles.map((r) => (
                    <option key={r} value={`role:${r}`}>
                      {r}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {shiftGroups.length ? (
                <optgroup label={tb("spotlight.groups")}>
                  {shiftGroups.map((r) => (
                    <option key={r} value={`group:${r}`}>
                      {r}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {props.departments.length ? (
                <optgroup label={tb("spotlight.departments")}>
                  {props.departments.map((d) => (
                    <option key={d.id} value={`dept:${d.id}`}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {props.tags.length ? (
                <optgroup label={tb("spotlight.tags")}>
                  {props.tags.map((x) => (
                    <option key={x.id} value={`tag:${x.id}`}>
                      {x.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
            {spotlight ? (
              <p role="status" className="text-muted-foreground text-xs">
                {tb("spotlight.count", {
                  n: draft.shifts.filter((x) => shiftLit(x)).length,
                })}
              </p>
            ) : null}
          </div>
        ) : null}
        <MoreMenu label={tb("key.title")} align="left" summaryClassName={barLink}>
          <div className="flex flex-col gap-2 p-2 text-xs">{keyItems}</div>
        </MoreMenu>
        {manager ? (
          <button
            type="button"
            className={barLink}
            aria-expanded={statsOpen}
            onClick={() => setStatsOpen((v) => !v)}
          >
            <BarChart3 aria-hidden />
            {tb("totals")}
          </button>
        ) : null}
        {manager && props.tools ? (
          <MoreMenu label={tb("planningTools")} align="left" summaryClassName={barLink}>
            <div className="p-2">{props.tools}</div>
          </MoreMenu>
        ) : null}
        {manager ? (
          <a href="#add-shift" className={barLink} onClick={() => openPanel("add-shift")}>
            <Plus aria-hidden />
            {t("addShift")}
          </a>
        ) : null}
        {manager ? (
          <a href="#templates" className={barLink} onClick={() => openPanel("templates")}>
            <LayoutTemplate aria-hidden />
            {tb("templatesLink")}
          </a>
        ) : null}
        {editable ? <span className="text-muted-foreground text-xs">{tb("dragHint")}</span> : null}
      </section>
      {props.weather?.note ? (
        <p className="text-muted-foreground -mt-2 px-1 text-right text-xs print:hidden">
          {props.weather.note}
        </p>
      ) : null}

      {/* Totals and filters, opened from the tools bar. */}
      {manager && statsOpen ? (
        <aside
          className="bg-surface shadow-card flex flex-wrap items-start gap-6 rounded-(--radius-box) border border-(--card-edge) p-4 text-sm print:hidden [&>*]:min-w-56 [&>*]:flex-1"
          aria-label={tb("stats.title")}
        >
          <dl className="grid grid-cols-2 gap-2">
            {(
              [
                [
                  t("totals.hours"),
                  totals.target
                    ? t("totals.ofTarget", { n: totals.hours, of: totals.target })
                    : String(totals.hours),
                ],
                ...(props.hoursBudget !== null
                  ? [
                      [
                        tb("stats.budget"),
                        (() => {
                          const v = variance(totals.hours, props.hoursBudget);
                          return v === null
                            ? String(props.hoursBudget)
                            : tb(v > 0 ? "stats.budgetOver" : "stats.budgetUnder", {
                                budget: props.hoursBudget,
                                diff: Math.abs(v),
                              });
                        })(),
                      ],
                    ]
                  : props.budgetLimited
                    ? [[tb("stats.budget"), props.budgetLimited]]
                    : []),
                [t("totals.shifts"), String(totals.shifts)],
                [t("totals.open"), String(totals.open)],
                [t("totals.people"), String(totals.people)],
                [t("totals.drafts"), String(totals.drafts)],
                [tb("stats.changed"), String(totals.changed)],
                ...(totals.training ? [[t("totals.training"), String(totals.training)]] : []),
              ] as [string, string][]
            ).map(([k, v]) => (
              <div key={k} className="flex flex-col">
                <dt className="text-muted-foreground text-xs">{k}</dt>
                <dd className="font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {dirty ? <p className="text-accent-text text-xs">{tb("stats.includesUnsaved")}</p> : null}
          {employmentTypes.length > 1 ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-xs font-semibold">{tb("stats.staffType")}</legend>
              {employmentTypes.map((x) => (
                <label key={x} className="flex items-center gap-2 text-xs">
                  <input
                    data-controlled={types.has(x)}
                    type="checkbox"
                    className="accent-primary size-4"
                    checked={types.has(x)}
                    onChange={(e) =>
                      setTypes((cur) => {
                        const next = new Set(cur);
                        if (e.target.checked) next.add(x);
                        else next.delete(x);
                        return next;
                      })
                    }
                  />
                  {props.employmentLabels[x] ?? x}
                </label>
              ))}
              {types.size ? (
                <button
                  type="button"
                  className="text-primary self-start text-xs font-semibold hover:underline"
                  onClick={() => setTypes(new Set())}
                >
                  {tb("stats.clearFilter")}
                </button>
              ) : null}
            </fieldset>
          ) : null}
          {props.tags.length ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-xs font-semibold">{tb("stats.tags")}</legend>
              {props.tags.map((x) => (
                <label key={x.id} className="flex items-center gap-2 text-xs">
                  <input
                    data-controlled={tagFilter.has(x.id)}
                    type="checkbox"
                    className="accent-primary size-4"
                    checked={tagFilter.has(x.id)}
                    onChange={(e) =>
                      setTagFilter((cur) => {
                        const next = new Set(cur);
                        if (e.target.checked) next.add(x.id);
                        else next.delete(x.id);
                        return next;
                      })
                    }
                  />
                  <span
                    className={cn(
                      deptClass(x.colour),
                      "dept-swatch inline-block size-2.5 rounded-full",
                    )}
                    aria-hidden
                  />
                  {x.name}
                </label>
              ))}
              {tagFilter.size ? (
                <button
                  type="button"
                  className="text-primary self-start text-xs font-semibold hover:underline"
                  onClick={() => setTagFilter(new Set())}
                >
                  {tb("stats.clearFilter")}
                </button>
              ) : null}
            </fieldset>
          ) : null}
          {props.weekPlanHref ? (
            <a
              href={props.weekPlanHref}
              className="text-primary text-xs font-semibold hover:underline"
            >
              {tb("weekPlanLink")}
            </a>
          ) : null}
          {props.statsExtra}
        </aside>
      ) : null}

      {/* The lifted block while dragging (filled in directly). Not for less movement or phones. */}
      <div
        ref={liftRef}
        aria-hidden
        inert
        className="rota-shape pointer-events-none fixed top-0 left-0 z-50 hidden md:motion-safe:block print:hidden"
      />
      {/* The floating "Move shift" / "Copy shift" label while dragging (filled in directly). */}
      <div
        ref={ghostRef}
        hidden
        role="status"
        className="bg-ink text-ink-foreground data-[copy=true]:bg-accent data-[copy=true]:text-accent-foreground pointer-events-none fixed top-0 left-0 z-50 rounded-md px-2 py-1 text-xs font-semibold whitespace-nowrap shadow-lg"
      />

      {/* Save bar */}
      {editable && (dirty || ops.length) ? (
        <div
          role="region"
          aria-label={tb("saveBar")}
          className={cn(
            "border-border bg-surface flex flex-wrap items-center gap-2 rounded-lg border p-3 shadow-lg",
            // Above the full-screen board; on the page, under open menus (z-40) and over the header.
            full
              ? "fixed inset-x-3 bottom-3 z-50"
              : "sticky bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-35 md:bottom-3",
          )}
        >
          <span className="text-sm font-semibold">{tb("unsavedCount", { n: summary.total })}</span>
          <span className="text-muted-foreground text-xs">
            {tb("summaryLine", {
              added: summary.added,
              changed: summary.changed,
              removed: summary.removed,
              other: summary.daysOff + summary.leave,
            })}
          </span>
          <span className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              className="h-11 sm:h-9"
              variant="secondary"
              onClick={undo}
              disabled={!ops.length}
            >
              <Undo2 aria-hidden />
              {tb("undo")}
            </Button>
            <Button
              size="sm"
              className="h-11 sm:h-9"
              variant="secondary"
              onClick={() => {
                if (confirm(tb("discardConfirm"))) setOps([]);
              }}
            >
              <X aria-hidden />
              {tb("discard")}
            </Button>
            <Button
              size="sm"
              className="h-11 sm:h-9"
              onClick={() => setReviewing(true)}
              disabled={!dirty}
            >
              <Save aria-hidden />
              {tb("reviewSave")}
            </Button>
          </span>
        </div>
      ) : null}

      {leaveFor ? (
        <LeaveDialog
          orgSlug={props.orgSlug}
          people={everyone
            .filter((x) => !x.isSelf && !x.gone)
            .sort((a, b) => a.name.localeCompare(b.name, "en-GB"))}
          types={props.leaveTypes}
          departments={props.plannable}
          initial={leaveFor}
          hasDraft={dirty}
          onClose={() => setLeaveFor(null)}
          onSaved={(message) => {
            setLeaveFor(null);
            if (message) notice?.(message);
            startRefresh(() => router.refresh());
          }}
        />
      ) : null}
      {building ? (
        <BuildDialog
          orgSlug={props.orgSlug}
          locationId={props.locationId}
          week={props.week}
          shifts={draft.shifts}
          names={names}
          departments={new Map(props.departments.map((d) => [d.id, d.name]))}
          days={days}
          templates={props.templates}
          onClose={() => setBuilding(false)}
          onAdd={(op, count) => {
            push(op);
            setBuilding(false);
            notice?.(tb("buildAdded", { count }));
          }}
        />
      ) : null}
      {publishing && pub ? (
        <ReviewDialog
          orgSlug={props.orgSlug}
          locationId={props.locationId}
          week={props.week}
          mode="publish"
          counts={pub}
          names={names}
          days={days}
          onClose={() => setPublishing(false)}
          onDone={(message) => {
            setPublishing(false);
            if (message) notice?.(message);
            startRefresh(() => router.refresh());
          }}
        />
      ) : null}
      {reviewing ? (
        <ReviewDialog
          orgSlug={props.orgSlug}
          locationId={props.locationId}
          week={props.week}
          mode="save"
          changes={changes}
          summary={summary}
          names={names}
          days={days}
          onClose={() => setReviewing(false)}
          onDone={(message) => {
            setReviewing(false);
            setSaved({ count: ops.length, base });
            if (message) notice?.(message);
            startRefresh(() => router.refresh());
          }}
        />
      ) : null}
    </div>
  );
}
