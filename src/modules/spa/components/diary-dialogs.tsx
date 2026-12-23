"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Ban, CalendarPlus, UsersRound, X } from "lucide-react";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";
import {
  dayMinutes,
  hhmm,
  londonSlotIso,
  type DiaryAppointment,
  type DiaryBlock,
  type DiaryMove,
  type DiaryPerson,
  type DiaryRoom,
  type DiaryTreatment,
} from "../diary";
import type { BlockFormProps } from "./block-form";
import type { ThermalFormProps } from "./thermal-form";

// The forms are only fetched when someone opens one, so the diary itself stays light.
const loading = () => <Skeleton className="h-40 w-full" />;
const BlockForm = dynamic(() => import("./block-form").then((m) => m.BlockForm), { loading });
const UnblockButton = dynamic(() => import("./block-form").then((m) => m.UnblockButton), {
  loading,
});
const ThermalForm = dynamic(() => import("./thermal-form").then((m) => m.ThermalForm), {
  loading,
});

export type SlotChoice = "book" | "block" | "many";

/** The small menu on an empty time: book, block, or add several thermal bookings. */
export function SlotMenu({
  title,
  at,
  choices,
  bookHref,
  onChoose,
  onClose,
}: {
  title: string;
  /** Where it was opened, on the screen. */
  at: { x: number; y: number };
  choices: SlotChoice[];
  bookHref: string;
  onChoose: (kind: "block" | "many") => void;
  /** `restore`: closed with the keyboard, so the focus goes back to what opened it. */
  onClose: (restore: boolean) => void;
}) {
  const t = useTranslations("spa.board");
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  // Next to the pointer, moved in from the edges of the screen; the first choice has the focus.
  useLayoutEffect(() => {
    const el = ref.current!;
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - width - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y + 4, window.innerHeight - height - 8))}px`;
    el.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) close.current(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current(true);
    };
    // Scrolled away from its time it closes. The last few pixels of a swipe that a tap stopped, or
    // a phone's address bar folding away, must not close what the tap has just opened.
    const width0 = window.innerWidth;
    const places = new Map<Element, [number, number]>();
    const placeOf = (e: Element): [number, number] => [e.scrollLeft, e.scrollTop];
    for (const e of [document.documentElement, ...document.elementsFromPoint(at.x, at.y)])
      places.set(e, placeOf(e));
    const onScroll = (e: Event) => {
      const box = e.target instanceof Element ? e.target : document.documentElement;
      const now = placeOf(box);
      const was = places.get(box) ?? now;
      places.set(box, was);
      if (Math.hypot(now[0] - was[0], now[1] - was[1]) > 24) close.current(false);
    };
    const onResize = () => {
      if (window.innerWidth !== width0) close.current(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [at.x, at.y]);
  const item =
    "hover:bg-surface-muted flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold [&_svg]:size-4 [&_svg]:text-accent-text focus-visible:outline-offset-[-3px]";
  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={id}
      className="border-border bg-surface text-foreground fixed top-0 left-0 z-50 w-64 max-w-[calc(100vw-1rem)] rounded-2xl border p-2 shadow-lg"
    >
      <p id={id} className="text-muted-foreground px-3 py-1 text-sm tabular-nums">
        {title}
      </p>
      {choices.map((c) =>
        c === "book" ? (
          <Link key={c} href={bookHref} className={item} onClick={() => onClose(false)}>
            <CalendarPlus aria-hidden />
            {t("bookHere")}
          </Link>
        ) : (
          <button
            key={c}
            type="button"
            aria-haspopup="dialog"
            className={item}
            onClick={() => onChoose(c)}
          >
            {c === "block" ? <Ban aria-hidden /> : <UsersRound aria-hidden />}
            {t(c === "block" ? "blockHere" : "manyHere")}
          </button>
        ),
      )}
    </div>
  );
}

const FIELD = "input:not([type=hidden]), select, textarea";

/** A modal over the diary, opened on its first field. The browser's own dialog keeps the focus in. */
function BoardDialog({
  title,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("spa.board");
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // The browser would choose Close. A form still being fetched has the focus once it is here.
    const first = () => {
      const el =
        // Of a set of choices, the one that is chosen: as Tab would do.
        body.current!.querySelector<HTMLElement>("input[type=radio]:checked") ??
        body.current!.querySelector<HTMLElement>(FIELD) ??
        body.current!.querySelector<HTMLElement>("button");
      el?.focus();
      return Boolean(el);
    };
    if (first()) return;
    const waiting = new MutationObserver(() => first() && waiting.disconnect());
    waiting.observe(body.current!, { childList: true, subtree: true });
    return () => waiting.disconnect();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby={id}
      className={cn(
        "bg-surface text-foreground border-border m-auto max-h-[90dvh] w-full max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border p-5 shadow-xl backdrop:bg-black/40",
        wide ? "sm:max-w-2xl" : "sm:max-w-md",
      )}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 id={id} className="min-w-0 pt-2 text-lg font-semibold break-words">
          {title}
        </h2>
        <Button
          size="icon"
          variant="ghost"
          aria-label={t("close")}
          onClick={() => ref.current?.close()}
        >
          <X aria-hidden />
        </Button>
      </div>
      <div ref={body}>{children}</div>
    </dialog>
  );
}

/** Blocks time, or with `edit` changes one block. */
export function BlockDialog({
  onClose,
  onSaved = onClose,
  rooms,
  ...props
}: Omit<BlockFormProps, "onSuccess" | "rooms"> & {
  rooms: DiaryRoom[];
  onClose: () => void;
  onSaved?: () => void;
}) {
  const t = useTranslations("spa.board");
  return (
    <BoardDialog title={t(props.edit ? "editBlockTitle" : "blockTitle")} wide onClose={onClose}>
      <BlockForm {...props} rooms={rooms} onSuccess={onSaved} />
    </BoardDialog>
  );
}

export function UnblockDialog({
  orgSlug,
  block,
  label,
  onClose,
  onEdit,
  onRemoved,
  onStale,
}: {
  orgSlug: string;
  block: DiaryBlock;
  label: string;
  onClose: () => void;
  onEdit: () => void;
  onRemoved: () => void;
  onStale: () => void;
}) {
  const t = useTranslations("spa.board");
  return (
    <BoardDialog title={t("unblockTitle")} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          {label}
          {block.reason ? ` · ${block.reason}` : null}
        </p>
        <Button
          type="button"
          size="md"
          className="self-start pointer-coarse:h-11"
          aria-label={t("editBlockNamed", { label })}
          onClick={onEdit}
        >
          {t("editBlock")}
        </Button>
        <UnblockButton
          orgSlug={orgSlug}
          block={block}
          label={label}
          onSuccess={onRemoved}
          onStale={onStale}
        />
      </div>
    </BoardDialog>
  );
}

export function ManyDialog({
  onClose,
  rooms,
  treatments,
  ...props
}: Omit<ThermalFormProps, "onSuccess" | "rooms" | "treatments"> & {
  rooms: DiaryRoom[];
  treatments: DiaryTreatment[];
  onClose: () => void;
}) {
  const t = useTranslations("spa.board");
  return (
    <BoardDialog title={t("manyTitle")} wide onClose={onClose}>
      <ThermalForm
        {...props}
        rooms={rooms}
        treatments={treatments.filter((x) => !x.archived)}
        onSuccess={onClose}
      />
    </BoardDialog>
  );
}

/** The same move as a drag, for a keyboard, a tap or a screen reader. */
export function MoveDialog({
  name,
  guests,
  appointment: a,
  day,
  needsTherapist,
  people,
  rooms,
  bookingHref,
  onMove,
  onClose,
}: {
  name: string;
  guests: number;
  appointment: DiaryAppointment;
  day: string;
  needsTherapist: boolean;
  people: DiaryPerson[];
  rooms: DiaryRoom[];
  bookingHref: string;
  onMove: (to: DiaryMove) => void;
  onClose: () => void;
}) {
  const t = useTranslations("spa.board");
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <BoardDialog title={t("moveTitle", { name })} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const [h, m] = String(data.get("time")).split(":").map(Number);
          const startsAt = londonSlotIso(day, h * 60 + m);
          if (!startsAt) return setError(t("problem.noSuchTime"));
          onMove({
            startsAt,
            roomId: String(data.get("room")) || null,
            therapistId: needsTherapist ? String(data.get("therapist")) || null : null,
          });
        }}
      >
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {guests > 1 ? (
          <p className="text-muted-foreground text-sm">{t("moveGroup", { n: guests })}</p>
        ) : null}
        <Field id={`${id}-time`} label={t("moveTime")}>
          <Input
            name="time"
            type="time"
            step={300}
            required
            autoFocus
            defaultValue={hhmm(dayMinutes(a.starts_at, day))}
          />
        </Field>
        {needsTherapist ? (
          <Field id={`${id}-therapist`} label={t("moveTherapist")}>
            <Select
              name="therapist"
              required
              defaultValue={people.find((p) => p.id === a.therapist_id)?.id ?? ""}
            >
              <option value="" disabled>
                {t("choose")}
              </option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id={`${id}-room`} label={t("moveRoom")}>
          <Select
            name="room"
            required
            // A room no longer used is not a choice: never quietly another one instead.
            defaultValue={rooms.find((r) => r.id === a.room_id)?.id ?? ""}
          >
            <option value="" disabled>
              {t("choose")}
            </option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t("moveSubmit")}</Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
        </div>
        <Link
          href={bookingHref}
          className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold underline"
        >
          {t("otherDay")}
        </Link>
      </form>
    </BoardDialog>
  );
}
