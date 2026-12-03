"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarOff, MoreHorizontal, Plane, Plus, Trash2, UserRoundPen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { useNotice } from "@/components/forms/notices";
import type { ActionResult } from "@/core/action-result";
import { cn } from "@/lib/utils";
import { moveShift } from "../planning-actions";
import { quickAddShift, quickLeave, quickRemoveShift, setDayOff } from "../quick-actions";

type Option = { id: string; name: string };
export type PersonOption = { membershipId: string; name: string; note?: string };

/** Runs a quick action, shows its notice and refreshes the grid. */
function useQuick(onDone: () => void) {
  const t = useTranslations("rota.quick");
  const notice = useNotice();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.status === "error") setError(r.message || t("errors.generic"));
      else {
        if (r.message) notice?.(r.message);
        onDone();
        router.refresh();
      }
    });
  return { pending, error, run, setError };
}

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
  children,
}: {
  label: string;
  className?: string;
  open: boolean;
  setOpen: (v: boolean) => void;
  children: React.ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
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
      setPos({
        top:
          height && below + height > window.innerHeight - 8
            ? Math.max(8, r.top - height - 4)
            : below,
        left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
      });
    };
    place();
    const frame = requestAnimationFrame(place);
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
        <MoreHorizontal className="size-4" aria-hidden />
      </button>
      {open && pos ? (
        <div
          ref={panel}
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
 * The menu in each person/day cell of the manager's week grid: add a shift,
 * record leave from that day, or mark (or clear) a day off.
 */
export function CellMenu({
  orgSlug,
  locationId,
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
}: {
  orgSlug: string;
  locationId: string;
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
}) {
  const t = useTranslations("rota.quick");
  const [open, setOpenRaw] = useState(false);
  const [view, setView] = useState<"menu" | "shift" | "leave">("menu");
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    if (!v) setView("menu");
  };
  const { pending, error, run, setError } = useQuick(() => setOpen(false));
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

  return (
    <Popover
      label={t("cellLabel", { name, date: dateLabel })}
      open={open}
      setOpen={setOpen}
      className="opacity-60 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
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
              disabled={pending}
              onClick={() =>
                run(() => setDayOff({ orgSlug, locationId, membershipId, date, off: false }))
              }
            >
              {t("clearDayOff")}
            </MenuItem>
          ) : !hasShifts && !onLeave ? (
            <MenuItem
              icon={CalendarOff}
              disabled={pending}
              onClick={() =>
                run(() => setDayOff({ orgSlug, locationId, membershipId, date, off: true }))
              }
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
            run(() =>
              quickAddShift({
                orgSlug,
                locationId,
                membershipId,
                departmentId: dept || null,
                date,
                start,
                end,
                breakMinutes: Number(breakMinutes) || 0,
                roleLabel: role,
              }),
            );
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
            <Button type="submit" size="sm" disabled={pending}>
              {t("addShiftButton")}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => go("menu")}>
              {t("back")}
            </Button>
          </span>
        </form>
      ) : null}
      {view === "leave" ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() =>
              quickLeave({
                orgSlug,
                locationId,
                membershipId,
                typeId,
                startsOn: date,
                endsOn: until,
                openShifts,
              }),
            );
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
            <Button type="submit" size="sm" disabled={pending || !typeId}>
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
 * The menu on each shift in the manager's week grid: change who works it, make
 * it an open shift, open the full editor, or remove it.
 */
export function ShiftMenu({
  orgSlug,
  shiftId,
  date,
  timeLabel,
  currentId,
  people,
  editHref,
}: {
  orgSlug: string;
  shiftId: string;
  date: string;
  timeLabel: string;
  currentId: string | null;
  people: PersonOption[];
  editHref: string;
}) {
  const t = useTranslations("rota.quick");
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { pending, error, run } = useQuick(() => setOpen(false));
  const [who, setWho] = useState("");
  const id = useId();
  const others = people.filter((p) => p.membershipId !== currentId);
  return (
    <Popover
      label={t("shiftLabel", { time: timeLabel })}
      open={open}
      setOpen={(v) => {
        setOpen(v);
        if (!v) setConfirm(false);
      }}
      className="bg-surface/80 absolute top-0.5 right-0.5 size-6"
    >
      <p className="text-muted-foreground text-xs font-semibold">{timeLabel}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {others.length ? (
        <form
          className="flex flex-col gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!who) return;
            run(() => moveShift({ orgSlug, shiftId, membershipId: who, date, copy: false }));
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
            <Button type="submit" size="sm" disabled={pending || !who}>
              {t("change")}
            </Button>
          </span>
        </form>
      ) : null}
      <div className="border-border flex flex-col border-t pt-1">
        {currentId ? (
          <MenuItem
            icon={UserRoundPen}
            disabled={pending}
            onClick={() =>
              run(() => moveShift({ orgSlug, shiftId, membershipId: null, date, copy: false }))
            }
          >
            {t("makeOpen")}
          </MenuItem>
        ) : null}
        <Link
          href={editHref}
          className="hover:bg-surface-muted focus-visible:ring-ring flex items-center gap-2 rounded-md px-2 py-2 font-medium focus-visible:ring-2 focus-visible:outline-none"
        >
          <MoreHorizontal className="size-4" aria-hidden />
          {t("editAll")}
        </Link>
        {confirm ? (
          <MenuItem
            icon={Trash2}
            tone="danger"
            disabled={pending}
            onClick={() => run(() => quickRemoveShift({ orgSlug, shiftId }))}
          >
            {t("confirmRemove")}
          </MenuItem>
        ) : (
          <MenuItem icon={Trash2} tone="danger" onClick={() => setConfirm(true)}>
            {t("remove")}
          </MenuItem>
        )}
      </div>
    </Popover>
  );
}
