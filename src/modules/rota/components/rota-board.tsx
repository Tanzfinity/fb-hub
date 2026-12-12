"use client";

import { HeroCard } from "@/components/ui/hero-card";
import { publishState } from "@/core/hero-figures";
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
import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BarChart3,
  ChevronRight,
  Crosshair,
  Hammer,
  LayoutGrid,
  Lock,
  LockOpen,
  Maximize2,
  Plane,
  Minimize2,
  MessageSquare,
  RotateCcw,
  Send,
  Save,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { useNotice } from "@/components/forms/notices";
import { deptClass } from "@/core/department-colours";
import { addDays, isoToLondonLocal, londonLocalToIso } from "@/core/time";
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
import { ReviewDialog } from "./review-dialog";
import { AddPersonMenu, PersonMenu } from "./person-menu";
import { BuildDialog } from "./build-dialog";
import { revertRotaWeek } from "../board-actions";
import { setWeekLock } from "../calendar-actions";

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
  /** The department used for grouping ("none" when not assigned). */
  group: string;
  /** Planning tags (managers only; empty for staff). */
  tagIds: string[];
  defaultDepartment: string | null;
};
export type BoardDay = { date: string; label: string; long: string };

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
  departments: { id: string; name: string; colour: string }[];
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
  statsExtra?: React.ReactNode;
  tools?: React.ReactNode;
  /** What publishing would announce: new drafts, changed shifts and removals. */
  publish?: { drafts: number; changed: number; removed: number; published: number };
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
    () => people.map((p) => ({ membershipId: p.membershipId, name: p.name })),
    [people],
  );
  // Managers edit the board unless the week is locked.
  const editable = manager && !props.locked;
  const [ops, setOps] = useState<DraftOp[]>([]);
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

  const draft = useMemo(() => applyDraft(base, ops), [base, ops]);
  const changes = useMemo(
    () => diffDraft(base, ops, props.locationId),
    [base, ops, props.locationId],
  );
  const summary = useMemo(() => summarise(base, changes), [base, changes]);
  const dirty = changes.length > 0;
  const push = useCallback((op: DraftOp) => setOps((o) => [...o, op]), []);
  // Deleting leave is saved at once (not a draft change), like recording it.
  const removeLeave = (leaveId: string) =>
    startRefresh(async () => {
      const r = await deleteLeave({ orgSlug: props.orgSlug, leaveId });
      if (r.message) notice?.(r.message);
      if (r.status === "success") router.refresh();
    });
  const undo = useCallback(() => setOps((o) => o.slice(0, -1)), []);

  // Warn before leaving with unsaved changes; Ctrl/Cmd+Z undoes the last change.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);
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
  const dragRef = useRef<{ id: string; label: string; copy: boolean } | null>(null);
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
    const paint = (x: number, y: number) => {
      const d = dragRef.current;
      const ghost = ghostRef.current;
      if (!d || !ghost) return;
      ghost.style.transform = `translate(${x + 12}px, ${y + 12}px)`;
      ghost.textContent = `${d.label} · ${d.copy ? ghostText.current.copy : ghostText.current.move}`;
      ghost.dataset.copy = d.copy ? "true" : "false";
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
      document.body.style.removeProperty("cursor");
      dragRef.current = null;
    };
    const begin = (copy: boolean) => {
      const p = pending.current;
      if (!p) return false;
      const s = draftShiftsRef.current.find((x) => x.id === p.id);
      if (!s) return false;
      dragRef.current = { id: p.id, label: `${hhmm(s.startsAt)}–${hhmm(s.endsAt)}`, copy };
      sourceRef.current = document.querySelector<HTMLElement>(`[data-shift="${p.id}"]`);
      sourceRef.current?.setAttribute("data-dragging", "");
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
    const body = (
      <>
        <span className="block font-semibold whitespace-nowrap tabular-nums">{label}</span>
        {s.roleLabel || s.departmentId ? (
          <span className="text-muted-foreground block truncate text-[11px] leading-tight">
            {[s.roleLabel, s.departmentId ? deptName.get(s.departmentId) : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
        {s.status === "draft" || s.changed || unsaved || s.isTraining || warnings.length ? (
          <span className="mt-0.5 flex flex-wrap gap-1">
            {unsaved ? (
              <Badge tone="accent" className="px-1 py-0 text-[10px]">
                {tb("unsaved")}
              </Badge>
            ) : s.status === "draft" ? (
              <Badge tone="neutral" className="px-1 py-0 text-[10px]">
                {t("draft")}
              </Badge>
            ) : s.changed ? (
              <Badge tone="warning" className="px-1 py-0 text-[10px]">
                {tb("changed")}
              </Badge>
            ) : null}
            {s.isTraining ? (
              <Badge tone="info" className="px-1 py-0 text-[10px]">
                {t("training.badge")}
              </Badge>
            ) : null}
            {warnings.length ? (
              <Badge tone="warning" className="px-1 py-0 text-[10px]" title={warnings.join("\n")}>
                <TriangleAlert aria-hidden className="size-3" />
                {warnings.length}
                <span className="sr-only">{warnings.join(". ")}</span>
              </Badge>
            ) : null}
          </span>
        ) : null}
      </>
    );
    const cls = cn(
      "dept-tint dept-edge border-border block rounded-md border px-1.5 py-1 text-xs",
      deptClass(s.departmentId ? colourOf.get(s.departmentId) : null),
      s.status === "draft" && "border-dashed",
      s.changed && "ring-warning ring-1",
      unsaved && "ring-accent ring-2",
      spotKind && (shiftLit(s) ? "ring-primary ring-2" : "opacity-30"),
    );
    if (!editable) return <div className={cls}>{body}</div>;
    return (
      <div
        className="rota-chip"
        data-shift={s.id}
        onPointerDown={(e) => {
          if (e.button !== 0 || pending.current) return;
          if ((e.target as HTMLElement).closest("button")) return;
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
        {isNewId(s.id) ? (
          <div className={cn(cls, "cursor-grab pr-7")}>{body}</div>
        ) : (
          <Link
            href={`${props.shiftHref}/${s.id}?week=${props.week}`}
            // Not prefetched: a big rota has hundreds of these.
            prefetch={false}
            draggable={false}
            onClick={(e) => {
              if (justDragged.current) e.preventDefault();
              else if (dirty && !confirm(tb("leaveConfirm"))) e.preventDefault();
            }}
            className={cn(cls, "hover:bg-surface-muted cursor-grab pr-7")}
          >
            {body}
          </Link>
        )}
        <ShiftMenu
          shiftId={s.id}
          date={shiftDate(s)}
          timeLabel={label}
          currentId={s.membershipId}
          people={personOptions}
          days={dayOptions}
          editHref={isNewId(s.id) || dirty ? null : `${props.shiftHref}/${s.id}?week=${props.week}`}
          onDraft={push}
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
        className={cn(
          "rota-cell group",
          d.date === props.today && "bg-accent/5",
          leave?.approved && "bg-leave/8",
          busy && !leave && "bg-surface-muted/70",
        )}
      >
        <div className="flex flex-col gap-1">
          {off ? (
            <Badge tone="neutral" className="w-full justify-center text-[11px]">
              {t("quick.dayOff")}
            </Badge>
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
          {editable ? (
            mine.length || off || leave ? (
              <div className="flex justify-end">{menu("dots")}</div>
            ) : (
              // An empty cell: add a shift, mark a day off in one click, or more.
              <div className="flex flex-col gap-0.5">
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
        const pool = everyone.filter((x) => x.membershipId !== p.membershipId);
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
    const pct = of ? Math.min(100, (hours / of) * 100) : 0;
    const over = of > 0 && hours > of;
    const warn = props.personWarnings[p.membershipId] ?? [];
    return (
      <th
        scope="row"
        className={cn(
          "border-border bg-surface sticky left-0 z-10 w-44 min-w-44 border-r border-b p-2 text-left align-top font-normal",
          p.isSelf && "bg-accent/5",
          spotKind && !personLit(p) && "text-muted-foreground",
        )}
      >
        {editable ? (
          <PersonMenu
            name={p.name}
            shiftCount={draft.shifts.filter((s) => s.membershipId === p.membershipId).length}
            candidates={() => latest.current?.swap(p) ?? []}
            onPick={(to) => latest.current?.swapTo(p, to)}
          />
        ) : (
          <span className="block truncate text-sm font-semibold">{p.name}</span>
        )}
        {p.role ? (
          <span className="text-muted-foreground block truncate text-[11px]">{p.role}</span>
        ) : null}
        {p.tagIds.length ? (
          <span className="mt-0.5 flex flex-wrap gap-1">
            {p.tagIds.map((id) => {
              const tag = tagName.get(id);
              return tag ? (
                <span
                  key={id}
                  className={cn(
                    deptClass(tag.colour),
                    "dept-tint border-border rounded-full border px-1.5 text-[10px] leading-4",
                  )}
                >
                  {tag.name}
                </span>
              ) : null;
            })}
          </span>
        ) : null}
        <span className="mt-1 flex items-center gap-1.5">
          {of ? (
            <span
              className="bg-surface-muted relative h-1.5 flex-1 overflow-hidden rounded-full"
              aria-hidden
            >
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  over ? "bg-warning" : hours >= of ? "bg-success" : "bg-primary",
                )}
                style={{ width: `${pct}%` }}
              />
            </span>
          ) : null}
          <span
            className={cn(
              "text-[11px] tabular-nums",
              over ? "text-warning font-semibold" : "text-muted-foreground",
            )}
          >
            {of ? t("hoursOf", { n: hours, of }) : t("hours", { n: hours })}
          </span>
        </span>
        {warn.length ? (
          <span
            className="text-warning mt-1 flex items-start gap-1 text-[11px]"
            title={warn.join("\n")}
          >
            <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
            {warn[0]}
            {warn.length > 1 ? ` +${warn.length - 1}` : ""}
          </span>
        ) : null}
      </th>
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
            people: visiblePeople.filter((p) => keyOf(p) === k),
          }));
        })()
      : props.group === "department"
        ? [
            ...props.departments.map((d) => ({ id: d.id, name: d.name, colour: d.colour })),
            { id: "none", name: t("view.noDepartment"), colour: "slate" },
          ]
            .map((g) => ({ ...g, people: visiblePeople.filter((p) => p.group === g.id) }))
            .filter((g) => g.people.length)
        : [{ id: "all", name: "", colour: "", people: visiblePeople }];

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
    </tr>
  );

  // Staff only ever see published shifts, so the planning states are for managers.
  const legend: [string, string][] = [
    ["dept-tint border-border border", tb("key.shift")],
    ...(manager
      ? ([
          ["border-border border border-dashed", tb("key.draft")],
          ["border-border border ring-1 ring-warning", tb("key.changed")],
          ["border-border border ring-2 ring-accent", tb("key.unsaved")],
        ] as [string, string][])
      : []),
    ["bg-surface-muted border border-border", tb("key.open")],
    ["bg-leave/25", tb("key.leave")],
    ["bg-surface-muted/70 border border-border", tb("key.unavailable")],
    ["bg-info/20", tb("key.training")],
  ];

  // ---- Day header extras: opening hours, events, forecast, comments ----
  const dayExtras = (date: string) => {
    const info = props.dayInfo[date];
    if (!info) return null;
    return (
      <span className="flex flex-col gap-0.5 font-normal">
        {info.hours ? (
          <span className="text-muted-foreground block text-[11px]">{info.hours}</span>
        ) : null}
        {info.events.map((e, i) => (
          <Badge
            key={i}
            tone={e.kind === "blackout" ? "danger" : "info"}
            className="block max-w-full truncate text-[10px]"
            title={e.name}
          >
            {e.kind === "blackout" ? tb("blackoutShort", { name: e.name }) : e.name}
          </Badge>
        ))}
        {manager && info.covers !== null ? (
          <span className="text-muted-foreground block text-[11px] tabular-nums">
            {info.suggested !== null
              ? tb("forecastWithHours", { covers: info.covers, hours: info.suggested })
              : tb("forecast", { covers: info.covers })}
          </span>
        ) : null}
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
    );
  };
  // People on during a time band (London clock times; bands may cross midnight).
  const onDuring = (date: string, start: string, end: string) => {
    const from = londonLocalToIso(`${date}T${start}`);
    const to = londonLocalToIso(`${end > start ? date : addDays(date, 1)}T${end}`);
    if (!from || !to) return 0;
    return new Set(
      draft.shifts
        .filter(
          (s) =>
            s.membershipId &&
            visibleIds.has(s.membershipId) &&
            new Date(s.startsAt) < new Date(to) &&
            new Date(s.endsAt) > new Date(from),
        )
        .map((s) => s.membershipId),
    ).size;
  };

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
      <div className="bg-surface shadow-card min-w-0 flex-1 overflow-x-auto rounded-[20px] border border-(--card-edge)">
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
  const hero = pub ? publishState(pub) : null;
  const weekState = !pub
    ? null
    : toPublish === 0
      ? pub.published
        ? "published"
        : "empty"
      : pub.published + pub.changed > 0 || pub.removed > 0
        ? "changed"
        : "draft";

  return (
    <div className="flex flex-col gap-3">
      {manager && pub && hero ? (
        <HeroCard
          title={tb(`hero.${hero.state}`)}
          value={hero.count}
          unit={tb("hero.unit", { count: hero.count })}
          note={hero.count ? tb("publishSummary", pub) : undefined}
          zeroNote={hero.state === "published" ? tb("hero.publishedNote") : tb("hero.emptyNote")}
          href="#publish"
          linkLabel={tb("hero.link")}
          className="max-w-xl"
        />
      ) : null}
      {manager && pub ? (
        <div id="publish" className="flex scroll-mt-24 flex-wrap items-center gap-2">
          {weekState === "published" ? (
            <Badge tone="success">{tb("state.published")}</Badge>
          ) : weekState === "changed" ? (
            <Badge tone="warning">{tb("state.changed")}</Badge>
          ) : weekState === "draft" ? (
            <Badge tone="neutral">{tb("state.draft")}</Badge>
          ) : null}
          {props.locked ? (
            <Badge tone="danger">
              <Lock className="size-3" aria-hidden />
              {tb("lock.locked")}
            </Badge>
          ) : null}
          <span className="ml-auto flex flex-wrap gap-2">
            {editable && props.leaveTypes.length ? (
              <Button
                size="sm"
                className="h-11 sm:h-9"
                variant="secondary"
                onClick={() =>
                  setLeaveFor({
                    date: days.some((d) => d.date === props.today) ? props.today : days[0].date,
                  })
                }
              >
                <Plane aria-hidden />
                {tb("recordLeave")}
              </Button>
            ) : null}
            {editable ? (
              <Button
                size="sm"
                className="h-11 sm:h-9"
                variant="secondary"
                onClick={() => setBuilding(true)}
              >
                <Hammer aria-hidden />
                {tb("build")}
              </Button>
            ) : null}
            {pub.changed + pub.removed + pub.drafts > 0 ? (
              <Button
                size="sm"
                className="h-11 sm:h-9"
                variant="secondary"
                disabled={dirty || reverting || props.locked}
                title={dirty ? tb("saveFirst") : undefined}
                onClick={() => {
                  if (!confirm(tb("revertConfirm", pub))) return;
                  startRevert(async () => {
                    const r = await revertRotaWeek({
                      orgSlug: props.orgSlug,
                      locationId: props.locationId,
                      week: props.week,
                    });
                    if (r.message) notice?.(r.message);
                    router.refresh();
                  });
                }}
              >
                <RotateCcw aria-hidden />
                {tb("revert")}
              </Button>
            ) : null}
            <Button
              size="sm"
              className="h-11 sm:h-9"
              disabled={dirty || toPublish === 0 || props.locked}
              title={dirty ? tb("saveFirst") : undefined}
              onClick={() => setPublishing(true)}
            >
              <Send aria-hidden />
              {toPublish ? tb("publishButton", { n: toPublish }) : t("allPublished")}
            </Button>
            {props.canLock ? (
              <Button
                size="sm"
                className="h-11 sm:h-9"
                variant="secondary"
                disabled={dirty || locking}
                title={dirty ? tb("saveFirst") : undefined}
                onClick={() => {
                  if (!confirm(props.locked ? tb("lock.unlockConfirm") : tb("lock.lockConfirm")))
                    return;
                  startLock(async () => {
                    const r = await setWeekLock({
                      orgSlug: props.orgSlug,
                      locationId: props.locationId,
                      week: props.week,
                      lock: !props.locked,
                    });
                    if (r.message) notice?.(r.message);
                    router.refresh();
                  });
                }}
              >
                {props.locked ? <LockOpen aria-hidden /> : <Lock aria-hidden />}
                {props.locked ? tb("lock.unlock") : tb("lock.lock")}
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}
      {manager && props.locked ? (
        <p role="status" className="text-muted-foreground text-sm">
          {props.canLock ? tb("lock.noticeCanUnlock") : tb("lock.notice")}
        </p>
      ) : null}
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
        aria-label={tb("key.title")}
      >
        <span className="text-muted-foreground font-semibold">{tb("key.title")}</span>
        {legend.map(([cls, label]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className={cn("inline-block size-3.5 rounded-sm", cls)} aria-hidden />
            {label}
          </span>
        ))}
        {props.departments.map((d) => (
          <span key={d.id} className={cn(deptClass(d.colour), "flex items-center gap-1.5")}>
            <span className="dept-swatch inline-block size-3 rounded-full" aria-hidden />
            <span className="dept-ink font-medium print:font-normal">{d.name}</span>
          </span>
        ))}
        {editable ? <span className="text-muted-foreground">{tb("dragHint")}</span> : null}
      </div>

      {manager ? (
        <div className="flex flex-wrap items-end gap-3 print:hidden">
          <div
            className="border-border flex overflow-hidden rounded-md border"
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
                  "flex h-11 items-center gap-1.5 px-3 text-sm font-semibold sm:h-9",
                  mode === m ? "bg-primary text-primary-foreground" : "hover:bg-surface-muted",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {tb(`mode.${m}`)}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="h-11 sm:h-9"
            onClick={() => {
              setMode("grid");
              setFull(true);
            }}
          >
            <Maximize2 aria-hidden />
            {tb("fullScreen")}
          </Button>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="rota-spotlight"
              className="text-muted-foreground flex items-center gap-1 text-xs font-medium"
            >
              <Crosshair className="size-3.5" aria-hidden />
              {tb("spotlight.label")}
            </label>
            <select
              id="rota-spotlight"
              value={spotlight}
              onChange={(e) => setSpotlight(e.target.value)}
              className="border-border bg-surface h-11 w-56 rounded-md border px-2 text-base sm:h-9 sm:text-sm"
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
          </div>
          {spotlight ? (
            <p role="status" className="text-muted-foreground pb-2 text-xs">
              {tb("spotlight.count", {
                n: draft.shifts.filter((x) => shiftLit(x)).length,
              })}
            </p>
          ) : null}
        </div>
      ) : null}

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
            "bg-surface shadow-card isolate hidden min-w-0 flex-1 rounded-[20px] border border-(--card-edge)",
            mode === "grid" && "md:block",
          )}
        >
          <div
            className={cn(
              "overflow-auto",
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
                <tr>
                  <th
                    scope="col"
                    className="border-border bg-surface sticky top-0 left-0 z-30 w-44 border-r border-b p-2 text-left text-xs font-semibold"
                  >
                    {t("person")}
                    <span className="text-muted-foreground block font-normal">
                      {tb("peopleShown", { n: visiblePeople.length })}
                    </span>
                  </th>
                  {days.map((d) => {
                    const planned = round(plannedByDay(d.date));
                    const target = round(props.targetHours[d.date] ?? 0);
                    return (
                      <th
                        key={d.date}
                        scope="col"
                        className={cn(
                          "border-border bg-surface sticky top-0 z-20 border-r border-b p-2 text-left align-top text-xs font-semibold",
                          d.date === props.today && "text-accent-text",
                        )}
                      >
                        {d.label}
                        {props.bankHolidays[d.date] ? (
                          <Badge
                            tone="accent"
                            className="mt-0.5 block max-w-full truncate text-[10px]"
                          >
                            {props.bankHolidays[d.date]}
                          </Badge>
                        ) : null}
                        {dayExtras(d.date)}
                        {props.dayHeaderExtras?.[d.date]}
                        <span
                          className={cn(
                            "block font-normal tabular-nums",
                            target && planned < target ? "text-warning" : "text-muted-foreground",
                          )}
                          title={tb("dayHoursHint")}
                        >
                          {target
                            ? tb("dayHours", { planned, target })
                            : tb("dayHoursNoTarget", { planned })}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {props.coverCells ? (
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
                  </tr>
                ) : null}
                {props.bands.length ? (
                  <tr>
                    <th
                      scope="row"
                      className="border-border bg-surface sticky left-0 z-10 border-r border-b p-2 text-left align-top text-xs font-semibold"
                    >
                      {tb("bands.title")}
                    </th>
                    {days.map((d) => (
                      <td key={d.date} className="border-border border-r border-b p-1 align-top">
                        <ul className="flex flex-col gap-0.5 text-[11px]">
                          {props.bands.map((b) => (
                            <li key={b.name} className="flex justify-between gap-1">
                              <span className="text-muted-foreground truncate">{b.name}</span>
                              <span className="font-semibold tabular-nums">
                                {onDuring(d.date, b.start, b.end)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>
                ) : null}
                {manager || totals.open ? openRow : null}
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
                  </tr>
                ) : (
                  groups.map((g) => (
                    <Fragment key={g.id}>
                      {g.name ? (
                        <tr>
                          <th
                            colSpan={days.length + 1}
                            scope="rowgroup"
                            className={cn(
                              deptClass(g.colour),
                              "border-border bg-surface-muted/60 dept-band sticky left-0 border-b p-1.5 text-left",
                            )}
                          >
                            <span className="flex items-center gap-2 text-xs font-semibold">
                              <span className="dept-swatch size-3 rounded-full" aria-hidden />
                              <span className="dept-ink font-bold tracking-wide uppercase print:font-semibold print:tracking-normal print:normal-case">
                                {g.name}
                              </span>
                              <span className="text-muted-foreground font-normal">
                                {t("view.peopleCount", { count: g.people.length })}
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
                    <td colSpan={days.length} className="border-border border-b" />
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
                  className="bg-surface shadow-card rounded-[20px] border border-(--card-edge) p-3"
                >
                  <h3
                    className={cn(
                      "mb-2 text-sm font-semibold",
                      d.date === props.today && "text-accent-text",
                    )}
                  >
                    {d.long}
                    <span className="text-muted-foreground ml-2 text-xs font-normal tabular-nums">
                      {props.targetHours[d.date]
                        ? tb("dayHours", {
                            planned: round(plannedByDay(d.date)),
                            target: round(props.targetHours[d.date]),
                          })
                        : tb("dayHoursNoTarget", { planned: round(plannedByDay(d.date)) })}
                    </span>
                  </h3>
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

        {/* Stats and tools */}
        {manager ? (
          <aside
            className={cn(
              "bg-surface shadow-card flex flex-col gap-3 rounded-[20px] border border-(--card-edge) p-3 text-sm lg:sticky",
              // Below the top bar on the page; at the top of the full-screen board's own scroll.
              full ? "lg:top-4" : "lg:top-[calc(var(--app-header-h)+1rem)]",
              statsOpen ? "lg:w-72" : "lg:w-auto",
            )}
            aria-label={tb("stats.title")}
          >
            <button
              type="button"
              className="flex items-center gap-2 text-left font-semibold"
              aria-expanded={statsOpen}
              onClick={() => setStatsOpen((v) => !v)}
            >
              <BarChart3 className="size-4" aria-hidden />
              <span className={cn(!statsOpen && "lg:sr-only")}>{tb("stats.title")}</span>
              <ChevronRight
                className={cn("ml-auto size-4 transition-transform", statsOpen && "rotate-90")}
                aria-hidden
              />
            </button>
            {statsOpen ? (
              <>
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
                {dirty ? (
                  <p className="text-accent-text text-xs">{tb("stats.includesUnsaved")}</p>
                ) : null}
                {employmentTypes.length > 1 ? (
                  <fieldset className="flex flex-col gap-1">
                    <legend className="mb-1 text-xs font-semibold">{tb("stats.staffType")}</legend>
                    {employmentTypes.map((x) => (
                      <label key={x} className="flex items-center gap-2 text-xs">
                        <input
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
                {props.tools}
              </>
            ) : null}
          </aside>
        ) : null}
      </div>

      {/* With the stats panel closed, the planning links stay in reach under the board. */}
      {manager && !statsOpen && props.tools ? (
        <div className="rota-tools-row bg-surface shadow-card rounded-[20px] border border-(--card-edge) px-3 py-2 text-sm">
          {props.tools}
        </div>
      ) : null}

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
            "border-border bg-surface z-50 flex flex-wrap items-center gap-2 rounded-lg border p-3 shadow-lg",
            full
              ? "fixed inset-x-3 bottom-3"
              : "sticky bottom-[calc(6.5rem+env(safe-area-inset-bottom))] md:bottom-3",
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
            .filter((x) => !x.isSelf)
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
            setOps([]);
            if (message) notice?.(message);
            startRefresh(() => router.refresh());
          }}
        />
      ) : null}
    </div>
  );
}
