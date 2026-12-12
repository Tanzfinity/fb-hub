"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/app-shell/bottom-sheet";
import { resetPreference, savePreference } from "@/core/workspace-prefs-actions";
import { cn } from "@/lib/utils";

export type PhoneCustomiseLabels = {
  open: string;
  title: string;
  /** "Choose up to {max} cards …" */
  hint: string;
  /** "You have {max} cards. …" */
  full: string;
  /** "Show {card}" */
  show: string;
  /** "Move {card} up" */
  moveUp: string;
  /** "Move {card} down" */
  moveDown: string;
  save: string;
  saving: string;
  reset: string;
  close: string;
  failed: string;
};

type PhoneCard = { key: string; name: string };

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

/** Switches a card on (at the end, while there is room) or off. Pure. */
export function togglePhoneCard(list: readonly string[], key: string, max: number): string[] {
  if (list.includes(key)) return list.filter((k) => k !== key);
  return list.length >= max ? [...list] : [...list, key];
}

/** Moves a chosen card one place up (-1) or down (1); the ends stay put. Pure. */
export function movePhoneCard(list: readonly string[], key: string, by: -1 | 1): string[] {
  const out = [...list];
  const i = out.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * The phone Overview's Customise button and sheet (approved spec, 12/12/2026): the cards the
 * person may see, each switched on or off and moved up or down, at most `max` on, saved for them
 * only under `surface` (separate from the desktop layout). Presentation only; the server still
 * shows only cards their modules and permissions allow. Phones only.
 */
export function PhoneCustomise({
  orgSlug,
  surface,
  cards,
  selected: initial,
  max,
  labels,
}: {
  orgSlug: string;
  surface: string;
  cards: PhoneCard[];
  selected: string[];
  max: number;
  labels: PhoneCustomiseLabels;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(initial);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const titleId = useId();
  const sheetId = useId();

  const run = (fn: () => Promise<{ status?: string }>) =>
    startTransition(async () => {
      const result = await fn().catch(() => ({ status: "error" }));
      if (result.status === "success") {
        setOpen(false);
        router.refresh();
      } else setError(true);
    });

  return (
    <div className="flex justify-center md:hidden print:hidden">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={sheetId}
        onClick={() => {
          setSelected(initial);
          setError(false);
          setOpen(true);
        }}
        className="glass-button text-foreground inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold"
      >
        <SlidersHorizontal aria-hidden className="size-4" />
        {labels.open}
      </button>
      <BottomSheet id={sheetId} open={open} onClose={() => setOpen(false)} labelledBy={titleId}>
        {open ? (
          <PhoneCustomiseBody
            titleId={titleId}
            cards={cards}
            selected={selected}
            max={max}
            labels={labels}
            pending={pending}
            error={error}
            onChange={setSelected}
            onSave={() => run(() => savePreference({ orgSlug, surface, doc: { order: selected } }))}
            onReset={() => run(() => resetPreference({ orgSlug, surface }))}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </BottomSheet>
    </div>
  );
}

/** The sheet's content: the note, the chosen cards in order, then the rest, and the buttons. */
export function PhoneCustomiseBody({
  titleId,
  cards,
  selected,
  max,
  labels,
  pending,
  error,
  onChange,
  onSave,
  onReset,
  onClose,
}: {
  titleId: string;
  cards: PhoneCard[];
  selected: string[];
  max: number;
  labels: PhoneCustomiseLabels;
  pending: boolean;
  error: boolean;
  onChange: (next: string[]) => void;
  onSave: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const byKey = new Map(cards.map((c) => [c.key, c]));
  const on = selected.flatMap((k) => byKey.get(k) ?? []);
  const off = cards.filter((c) => !selected.includes(c.key));
  const full = on.length >= max;

  const row = (card: PhoneCard, index: number | null) => {
    const checked = index !== null;
    return (
      <li
        key={card.key}
        data-phone-card={card.key}
        className="border-border flex min-h-14 items-center gap-2 border-b px-2 last:border-b-0"
      >
        <span className="min-w-0 flex-1 text-[15px] font-semibold">{card.name}</span>
        {checked ? (
          <>
            <button
              type="button"
              aria-label={fill(labels.moveUp, { card: card.name })}
              disabled={index === 0}
              onClick={() => onChange(movePhoneCard(selected, card.key, -1))}
              className="text-muted-foreground hover:bg-surface-muted flex size-11 items-center justify-center rounded-full disabled:opacity-40"
            >
              <ArrowUp aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={fill(labels.moveDown, { card: card.name })}
              disabled={index === on.length - 1}
              onClick={() => onChange(movePhoneCard(selected, card.key, 1))}
              className="text-muted-foreground hover:bg-surface-muted flex size-11 items-center justify-center rounded-full disabled:opacity-40"
            >
              <ArrowDown aria-hidden className="size-4" />
            </button>
          </>
        ) : null}
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={fill(labels.show, { card: card.name })}
          disabled={!checked && full}
          onClick={() => onChange(togglePhoneCard(selected, card.key, max))}
          className="group flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-40"
        >
          <span
            aria-hidden
            className={cn(
              "relative h-7 w-12 rounded-full transition-colors",
              checked ? "bg-primary" : "bg-border",
            )}
          >
            <span
              className={cn(
                "bg-surface absolute top-0.5 size-6 rounded-full shadow transition-[left]",
                checked ? "left-[22px]" : "left-0.5",
              )}
            />
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="px-1">
      <div className="flex items-center gap-3 px-1 pb-2">
        <h2 id={titleId} className="min-w-0 flex-1 text-lg font-extrabold">
          {labels.title}
        </h2>
        <button
          type="button"
          aria-label={labels.close}
          onClick={onClose}
          className="glass-button text-foreground flex size-11 shrink-0 items-center justify-center rounded-full"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
      <p className="text-muted-foreground px-1 text-sm">{fill(labels.hint, { max })}</p>
      {full ? (
        <p className="text-foreground mt-2 px-1 text-sm font-semibold" aria-live="polite">
          {fill(labels.full, { max })}
        </p>
      ) : null}
      <ul className="border-border bg-surface mt-3 rounded-2xl border">
        {on.map((c, i) => row(c, i))}
        {off.map((c) => row(c, null))}
      </ul>
      {error ? (
        <p role="alert" className="text-danger mt-3 px-1 text-sm font-semibold">
          {labels.failed}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={onReset}
          className="min-h-11"
        >
          {labels.reset}
        </Button>
        <Button type="button" disabled={pending} onClick={onSave} className="min-h-11">
          {pending ? labels.saving : labels.save}
        </Button>
      </div>
    </div>
  );
}
