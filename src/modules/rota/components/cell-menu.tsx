"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CalendarOff,
  Copy,
  MoreHorizontal,
  MoveRight,
  Plane,
  Plus,
  Trash2,
  UserRoundPen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import { NEW_PREFIX, type BoardShift, type DraftOp } from "../draft";
import { shiftTimes } from "../week";

/**
 * The rota board's quick menus. Every choice here is a draft change: nothing
 * is saved until the manager reviews and saves the board's changes.
 */

type Option = { id: string; name: string };
export type PersonOption = { membershipId: string; name: string; note?: string };

let seq = 0;
/** A temporary id for a shift that only exists in the draft. */
export const newShiftId = () => `${NEW_PREFIX}${Date.now().toString(36)}-${(seq++).toString(36)}`;

/**
 * A small menu anchored to its button. It is positioned on the page (fixed), so
 * it is not clipped by the grid's scroll area, and follows its button on scroll.
 * Escape or a click outside closes it; Escape returns focus to the button.
 */
function Popover({
  label,
  className,
  open,
  setOpen,
  trigger,
  children,
}: {
  label: string;
  className?: string;
  /** Visible trigger content; a "⋯" icon when not given. */
  trigger?: React.ReactNode;
  open: boolean;
  setOpen: (v: boolean) => void;
  children: React.ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const placeRef = useRef<(() => void) | null>(null);
  // Content can change size (e.g. the leave form opens): place it again.
  const observer = useRef<ResizeObserver | null>(null);
  const panelRef = useCallback((node: HTMLDivElement | null) => {
    panel.current = node;
    observer.current?.disconnect();
    observer.current = null;
    if (node) {
      observer.current = new ResizeObserver(() => placeRef.current?.());
      observer.current.observe(node);
    }
  }, []);
  const id = useId();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const setOpenRef = useRef(setOpen);
  useEffect(() => {
    setOpenRef.current = setOpen;
  });
  useEffect(() => {
    if (!open) return;
    // Below the button, or above it when there is no room; follows it on scroll.
    const place = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r) return;
      const width = 288;
      const height = panel.current?.offsetHeight ?? 0;
      const below = r.bottom + 4;
      const room = window.innerHeight - 8;
      // Below the button if it fits, else above it, else as low as fits on screen.
      const top =
        !height || below + height <= room
          ? below
          : r.top - height - 4 >= 8
            ? r.top - height - 4
            : Math.max(8, room - height);
      setPos({
        top,
        left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
      });
    };
    place();
    const frame = requestAnimationFrame(place);
    placeRef.current = place;
    const close = () => setOpenRef.current(false);
    const onDown = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node))
        close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        button.current?.focus();
      }
    };
    const onScroll = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) place();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      placeRef.current = null;
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  // Move focus into the menu once, when it first appears.
  const focused = useRef(false);
  useEffect(() => {
    if (!open) {
      focused.current = false;
      return;
    }
    if (pos && !focused.current) {
      focused.current = true;
      panel.current
        ?.querySelector<HTMLElement>("button, select, input")
        ?.focus({ preventScroll: true });
    }
  }, [open, pos]);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className={cn(
          "text-muted-foreground hover:bg-surface-muted hover:text-foreground focus-visible:ring-ring inline-flex size-7 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none print:hidden",
          className,
        )}
      >
        {trigger ?? <MoreHorizontal className="size-4" aria-hidden />}
      </button>
      {open && pos ? (
        <div
          ref={panelRef}
          id={id}
          role="dialog"
          aria-label={label}
          style={{ top: pos.top, left: pos.left }}
          className="border-border bg-surface fixed z-50 flex max-h-[70vh] w-72 flex-col gap-2 overflow-y-auto rounded-lg border p-3 text-sm shadow-lg"
        >
          {children}
        </div>
      ) : null}
    </>
  );
}

function MenuItem({
  icon: Icon,
  children,
  onClick,
  disabled,
  tone,
}: {
  icon: typeof Plus;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "hover:bg-surface-muted focus-visible:ring-ring flex w-full items-center gap-2 rounded-md px-2 py-2 text-left font-medium focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50",
        tone === "danger" && "text-danger",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {children}
    </button>
  );
}

/**
 * The menu in each person/day cell: add a shift, record leave from that day,
 * or mark (or clear) a day off. Shown as "⋯", or as an "Add shift" button in
 * an empty cell (which opens straight on the new shift form).
 */
export function CellMenu({
  membershipId,
  name,
  date,
  dateLabel,
  hasShifts,
  dayOff,
  onLeave,
  isSelf,
  leaveTypes,
  departments,
  defaultDepartment,
  requireDepartment,
  weekEnd,
  variant = "dots",
  onDraft,
}: {
  membershipId: string;
  name: string;
  date: string;
  dateLabel: string;
  hasShifts: boolean;
  dayOff: boolean;
  onLeave: boolean;
  isSelf: boolean;
  leaveTypes: Option[];
  departments: Option[];
  defaultDepartment: string | null;
  requireDepartment: boolean;
  weekEnd: string;
  variant?: "dots" | "add";
  onDraft: (op: DraftOp) => void;
}) {
  const t = useTranslations("rota.quick");
  const first = variant === "add" ? "shift" : "menu";
  const [open, setOpenRaw] = useState(false);
  const [view, setView] = useState<"menu" | "shift" | "leave">(first);
  const [error, setError] = useState<string | null>(null);
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    if (!v) {
      setView(first);
      setError(null);
    }
  };
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [breakMinutes, setBreak] = useState("30");
  const [dept, setDept] = useState(defaultDepartment ?? "");
  const [role, setRole] = useState("");
  const [typeId, setTypeId] = useState(leaveTypes[0]?.id ?? "");
  const [until, setUntil] = useState(date);
  const [openShifts, setOpenShifts] = useState(true);
  const ids = useId();
  const go = (v: typeof view) => {
    setError(null);
    setView(v);
  };
  const done = (op: DraftOp) => {
    onDraft(op);
    setOpen(false);
  };

  return (
    <Popover
      label={
        variant === "add"
          ? t("addLabel", { name, date: dateLabel })
          : t("cellLabel", { name, date: dateLabel })
      }
      open={open}
      setOpen={setOpen}
      trigger={
        variant === "add" ? (
          <span className="flex items-center gap-1 text-xs font-medium">
            <Plus className="size-3.5" aria-hidden />
            {t("addShiftShort")}
          </span>
        ) : undefined
      }
      className={
        variant === "add"
          ? "group-hover:border-border h-7 w-full justify-center border border-dashed border-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-60"
          : "opacity-60 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
      }
    >
      <p className="text-muted-foreground text-xs font-semibold">
        {name} · {dateLabel}
      </p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {view === "menu" ? (
        <div className="flex flex-col">
          <MenuItem icon={Plus} onClick={() => go("shift")}>
            {t("addShift")}
          </MenuItem>
          {!isSelf && leaveTypes.length ? (
            <MenuItem icon={Plane} onClick={() => go("leave")}>
              {t("recordLeave")}
            </MenuItem>
          ) : null}
          {dayOff ? (
            <MenuItem
              icon={CalendarOff}
              onClick={() => done({ kind: "dayOff", membershipId, date, off: false })}
            >
              {t("clearDayOff")}
            </MenuItem>
          ) : !hasShifts && !onLeave ? (
            <MenuItem
              icon={CalendarOff}
              onClick={() => done({ kind: "dayOff", membershipId, date, off: true })}
            >
              {t("markDayOff")}
            </MenuItem>
          ) : null}
        </div>
      ) : null}
      {view === "shift" ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const times = shiftTimes(date, start, end);
            if (!times) return setError(t("errors.times"));
            if (Date.parse(times.endsAt) - Date.parse(times.startsAt) > 16 * 3600e3)
              return setError(t("errors.tooLong"));
            if (requireDepartment && !dept) return setError(t("errors.department"));
            const shift: BoardShift = {
              id: newShiftId(),
              membershipId,
              departmentId: dept || null,
              startsAt: times.startsAt,
              endsAt: times.endsAt,
              breakMinutes: Math.min(180, Math.max(0, Number(breakMinutes) || 0)),
              breakStart: null,
              roleLabel: role.trim() || null,
              notes: null,
              isTraining: false,
              requiredSkillId: null,
              status: "draft",
              changed: false,
            };
            done({ kind: "add", shift });
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-s`}>{t("start")}</Label>
              <Input
                id={`${ids}-s`}
                type="time"
                required
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-e`}>{t("end")}</Label>
              <Input
                id={`${ids}-e`}
                type="time"
                required
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-b`}>{t("break")}</Label>
              <Input
                id={`${ids}-b`}
                type="number"
                min={0}
                max={180}
                step={5}
                value={breakMinutes}
                onChange={(e) => setBreak(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-r`}>{t("role")}</Label>
              <Input
                id={`${ids}-r`}
                maxLength={60}
                value={role}
                onChange={(e) => setRole(e.target.value)}
              />
            </div>
          </div>
          {departments.length ? (
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${ids}-d`}>{t("department")}</Label>
              <Select
                id={`${ids}-d`}
                required={requireDepartment}
                value={dept}
                onChange={(e) => setDept(e.target.value)}
              >
                {requireDepartment ? null : <option value="">{t("wholeProperty")}</option>}
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          <p className="text-muted-foreground text-xs">{t("draftHint")}</p>
          <span className="flex gap-2">
            <Button type="submit" size="sm">
              {t("addShiftButton")}
            </Button>
            {variant === "dots" ? (
              <Button type="button" size="sm" variant="secondary" onClick={() => go("menu")}>
                {t("back")}
              </Button>
            ) : null}
          </span>
        </form>
      ) : null}
      {view === "leave" ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (until < date) return setError(t("errors.dates"));
            done({
              kind: "leave",
              membershipId,
              typeId,
              typeName: leaveTypes.find((x) => x.id === typeId)?.name ?? "",
              from: date,
              to: until,
              openShifts,
            });
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-t`}>{t("leaveType")}</Label>
            <Select
              id={`${ids}-t`}
              required
              value={typeId}
              onChange={(e) => setTypeId(e.target.value)}
            >
              {leaveTypes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-u`}>{t("until")}</Label>
            <Input
              id={`${ids}-u`}
              type="date"
              required
              min={date}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
            {until === date ? (
              <span className="text-muted-foreground text-xs">{t("sameDay")}</span>
            ) : until > weekEnd ? (
              <span className="text-muted-foreground text-xs">{t("beyondWeek")}</span>
            ) : null}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="accent-primary mt-0.5 size-4"
              checked={openShifts}
              onChange={(e) => setOpenShifts(e.target.checked)}
            />
            {t("openShifts")}
          </label>
          <p className="text-muted-foreground text-xs">{t("leaveHint")}</p>
          <span className="flex gap-2">
            <Button type="submit" size="sm" disabled={!typeId}>
              {t("recordLeaveButton")}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => go("menu")}>
              {t("back")}
            </Button>
          </span>
        </form>
      ) : null}
    </Popover>
  );
}

/**
 * The menu on each shift: change who works it, make it open, move or copy it
 * to another person or day (the keyboard and touch alternative to dragging),
 * open the full editor, or remove it.
 */
export function ShiftMenu({
  shiftId,
  date,
  timeLabel,
  currentId,
  people,
  days,
  editHref,
  onDraft,
}: {
  shiftId: string;
  date: string;
  timeLabel: string;
  currentId: string | null;
  people: PersonOption[];
  days: { date: string; label: string }[];
  /** The full editor, for shifts already saved. */
  editHref: string | null;
  onDraft: (op: DraftOp) => void;
}) {
  const t = useTranslations("rota.quick");
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState("");
  const [toWho, setToWho] = useState(currentId ?? "");
  const [toDay, setToDay] = useState(date);
  const id = useId();
  const others = people.filter((p) => p.membershipId !== currentId);
  const done = (op: DraftOp) => {
    onDraft(op);
    setOpen(false);
  };
  return (
    <Popover
      label={t("shiftLabel", { time: timeLabel })}
      open={open}
      setOpen={setOpen}
      className="bg-surface/80 absolute top-0.5 right-0.5 size-6"
    >
      <p className="text-muted-foreground text-xs font-semibold">{timeLabel}</p>
      {others.length ? (
        <form
          className="flex flex-col gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (who) done({ kind: "assign", id: shiftId, membershipId: who });
          }}
        >
          <Label htmlFor={id} className="flex items-center gap-1.5">
            <UserRoundPen className="size-4" aria-hidden />
            {t("changePerson")}
          </Label>
          <span className="flex gap-2">
            <Select id={id} required value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="" disabled>
                {t("choosePerson")}
              </option>
              {others.map((p) => (
                <option key={p.membershipId} value={p.membershipId}>
                  {p.note ? `${p.name} (${p.note})` : p.name}
                </option>
              ))}
            </Select>
            <Button type="submit" size="sm" disabled={!who}>
              {t("change")}
            </Button>
          </span>
        </form>
      ) : null}
      <fieldset className="border-border flex flex-col gap-1 border-t pt-2">
        <legend className="sr-only">{t("moveCopy")}</legend>
        <span className="text-xs font-semibold">{t("moveCopy")}</span>
        <span className="grid grid-cols-2 gap-2">
          <Select
            aria-label={t("toPerson")}
            value={toWho}
            onChange={(e) => setToWho(e.target.value)}
          >
            <option value="">{t("openShift")}</option>
            {people.map((p) => (
              <option key={p.membershipId} value={p.membershipId}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select aria-label={t("toDay")} value={toDay} onChange={(e) => setToDay(e.target.value)}>
            {days.map((d) => (
              <option key={d.date} value={d.date}>
                {d.label}
              </option>
            ))}
          </Select>
        </span>
        <span className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              done({ kind: "move", id: shiftId, membershipId: toWho || null, date: toDay })
            }
          >
            <MoveRight aria-hidden />
            {t("moveButton")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() =>
              done({
                kind: "copy",
                id: shiftId,
                membershipId: toWho || null,
                date: toDay,
                newId: newShiftId(),
              })
            }
          >
            <Copy aria-hidden />
            {t("copyButton")}
          </Button>
        </span>
      </fieldset>
      <div className="border-border flex flex-col border-t pt-1">
        {currentId ? (
          <MenuItem
            icon={UserRoundPen}
            onClick={() => done({ kind: "assign", id: shiftId, membershipId: null })}
          >
            {t("makeOpen")}
          </MenuItem>
        ) : null}
        {editHref ? (
          <Link
            href={editHref}
            className="hover:bg-surface-muted focus-visible:ring-ring flex items-center gap-2 rounded-md px-2 py-2 font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            <MoreHorizontal className="size-4" aria-hidden />
            {t("editAll")}
          </Link>
        ) : null}
        <MenuItem icon={Trash2} tone="danger" onClick={() => done({ kind: "remove", id: shiftId })}>
          {t("remove")}
        </MenuItem>
      </div>
    </Popover>
  );
}
