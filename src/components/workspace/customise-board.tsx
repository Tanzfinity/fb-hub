"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  GripVertical,
  Maximize2,
  Minimize2,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { resetPreference, savePreference } from "@/core/workspace-prefs-actions";
import {
  addCard,
  layoutDoc,
  moveAmongShown,
  moveCard,
  moveCardTo,
  toggleCard,
  toggleWide,
  type EditableCard,
} from "@/core/workspace-customise";
import { cn } from "@/lib/utils";

export type CustomiseLabels = {
  open: string;
  title: string;
  intro: string;
  save: string;
  cancel: string;
  reset: string;
  alwaysShown: string;
  hiddenBadge: string;
  /** "{card}" is replaced with the card's name. */
  moveUp: string;
  moveDown: string;
  hide: string;
  show: string;
  saved: string;
  failed: string;
  /** Optional note under the intro (e.g. where the order applies). */
  note?: string;
  /** Words for pages with card sizes (the overview); "{card}" is replaced as above. */
  sizes?: {
    dragHint: string;
    wide: string;
    half: string;
    makeWide: string;
    makeHalf: string;
    addTitle: string;
    addIntro: string;
    add: string;
    addEmpty: string;
  };
};

/** Pages with card sizes: cards can be full or half width, and these keys keep their size. */
export type CardSizes = { fixed: readonly string[] };

/** One choice about the page itself (the top of Home), saved in the same document as the cards. */
export type PageChoice = {
  /** Its key in the saved `values`. */
  name: string;
  legend: string;
  value: string;
  options: { value: string; label: string }[];
  /** Shown under the choice (Home: the person's own picture picker). */
  extra?: React.ReactNode;
};

/** For pages that place the button and the editor themselves (`placement="inside"`). */
const Board = React.createContext<{
  editing: boolean;
  openId: string;
  label: string;
  open: () => void;
  editor: React.ReactNode;
} | null>(null);

/** The Customise button, wherever the page wants it inside its CustomiseBoard. */
export function CustomiseButton({ className }: { className?: string }) {
  const board = React.useContext(Board);
  if (!board) return null;
  return (
    <Button
      id={board.openId}
      type="button"
      onClick={board.open}
      aria-expanded={board.editing}
      className={className}
    >
      {board.label}
    </Button>
  );
}

/** Where the editor opens inside its CustomiseBoard. Nothing while it is closed. */
export function CustomiseEditor({ className }: { className?: string }) {
  const board = React.useContext(Board);
  return board?.editing ? <div className={className}>{board.editor}</div> : null;
}

const fill = (template: string, card: string) => template.replace("{card}", card);

/**
 * Customise mode for a page of cards: move cards up or down and hide or show them, then save
 * (one save per change set, through savePreference). Every change has a button, so it works
 * with a keyboard, a screen reader and one finger (WCAG 2.2 2.5.7); pages with sizes also let
 * a mouse drag rows, set full or half width and add hidden cards back. The list only ever holds
 * cards the person is allowed (the server filtered them), and mandatory cards cannot be
 * hidden; the server applies the same rules again when the page is drawn.
 */
export function CustomiseBoard({
  orgSlug,
  surface,
  cards: initial,
  names,
  labels,
  placement = "top",
  openClassName,
  sizes,
  choice,
  children,
}: {
  orgSlug: string;
  surface: string;
  cards: EditableCard[];
  /** Card key → its name, as shown in the list. */
  names: Record<string, string>;
  labels: CustomiseLabels;
  /** "inside": the page places CustomiseButton and CustomiseEditor among its children. */
  placement?: "top" | "bottom" | "inside";
  /** Extra classes for the Customise button's row (the Overview hides it on phones). */
  openClassName?: string;
  /** Turns on drag and drop, full/half width and the Add widgets list. */
  sizes?: CardSizes;
  choice?: PageChoice;
  children: React.ReactNode;
}) {
  const [editing, setEditing] = React.useState(false);
  const [cards, setCards] = React.useState(initial);
  const [chosen, setChosen] = React.useState(choice?.value);
  const [status, setStatus] = React.useState<{ tone: "success" | "danger"; text: string } | null>(
    null,
  );
  const [pending, startTransition] = React.useTransition();
  const headingId = React.useId();
  const openId = React.useId();

  // Focus moves to the editor's heading when it opens, and back to the button when it closes.
  React.useEffect(() => {
    if (editing) document.getElementById(headingId)?.focus();
  }, [editing, headingId]);

  const close = () => {
    setEditing(false);
    requestAnimationFrame(() => document.getElementById(openId)?.focus());
  };

  const run = (fn: () => Promise<{ status?: string }>) =>
    startTransition(async () => {
      const result = await fn().catch(() => ({ status: "error" }));
      if (result.status === "success") {
        setStatus({ tone: "success", text: labels.saved });
        close();
      } else {
        setStatus({ tone: "danger", text: labels.failed });
      }
    });

  const doc = {
    ...layoutDoc(cards),
    ...(choice ? { values: { [choice.name]: chosen ?? choice.value } } : {}),
  };
  const save = () => run(() => savePreference({ orgSlug, surface, doc }));
  const reset = () => run(() => resetPreference({ orgSlug, surface }));

  const open = () => {
    setCards(initial);
    setChosen(choice?.value);
    setStatus(null);
    setEditing(true);
  };

  const openButton = (
    <div className={cn("flex justify-end", placement === "bottom" && "pt-2", openClassName)}>
      <Button id={openId} type="button" variant="ghost" onClick={open}>
        <SlidersHorizontal aria-hidden />
        {labels.open}
      </Button>
    </div>
  );

  const editor = editing ? (
    <Card aria-labelledby={headingId}>
      <CardHeader>
        <CardTitle id={headingId} tabIndex={-1} className="outline-none">
          {labels.title}
        </CardTitle>
        <CardDescription>{labels.intro}</CardDescription>
        {labels.note ? <CardDescription>{labels.note}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {status?.tone === "danger" ? <Alert tone="danger">{status.text}</Alert> : null}
        {choice ? (
          <fieldset className="flex flex-col gap-2" disabled={pending}>
            <legend className="mb-2 text-sm font-semibold">{choice.legend}</legend>
            <div className="flex flex-wrap items-center gap-x-6">
              {choice.options.map((o) => (
                <label key={o.value} className="flex min-h-11 items-center gap-2.5">
                  <input
                    data-controlled={chosen === o.value}
                    type="radio"
                    name={`${headingId}-${choice.name}`}
                    value={o.value}
                    checked={chosen === o.value}
                    onChange={() => setChosen(o.value)}
                    className="size-5 accent-(--accent-text)"
                  />
                  {o.label}
                </label>
              ))}
              {choice.extra}
            </div>
          </fieldset>
        ) : null}
        <CardRows
          cards={cards}
          names={names}
          labels={labels}
          sizes={sizes}
          pending={pending}
          onChange={setCards}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={save} disabled={pending}>
            {labels.save}
          </Button>
          <Button type="button" variant="secondary" onClick={close} disabled={pending}>
            {labels.cancel}
          </Button>
          <Button type="button" variant="ghost" onClick={reset} disabled={pending}>
            {labels.reset}
          </Button>
        </div>
      </CardContent>
    </Card>
  ) : null;

  if (placement === "inside")
    return (
      <Board.Provider value={{ editing, openId, label: labels.open, open, editor }}>
        <p role="status" className="sr-only">
          {status?.tone === "success" ? status.text : ""}
        </p>
        {children}
      </Board.Provider>
    );

  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {status?.tone === "success" ? status.text : ""}
      </p>
      {editing ? editor : placement === "top" ? openButton : null}
      {children}
      {!editing && placement === "bottom" ? openButton : null}
    </div>
  );
}

/** The editor's list. With `sizes`, hidden cards move to an "Add widgets" list below it. */
export function CardRows({
  cards,
  names,
  labels,
  sizes,
  pending,
  onChange,
}: {
  cards: EditableCard[];
  names: Record<string, string>;
  labels: CustomiseLabels;
  sizes?: CardSizes;
  pending: boolean;
  onChange: (update: (cards: EditableCard[]) => EditableCard[]) => void;
}) {
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<string | null>(null);
  const sized = sizes && labels.sizes ? { ...sizes, words: labels.sizes } : null;
  const listed = sized ? cards.filter((c) => !c.hidden) : cards;
  const hidden = sized ? cards.filter((c) => c.hidden) : [];
  const move = (key: string, by: -1 | 1) =>
    onChange((c) => (sized ? moveAmongShown(c, key, by) : moveCard(c, key, by)));
  const nameOf = (key: string) => names[key] ?? key;

  return (
    <>
      <ol className="divide-border flex flex-col divide-y">
        {listed.map((card, i) => {
          const name = nameOf(card.key);
          const canResize = sized && card.wide !== undefined && !sized.fixed.includes(card.key);
          return (
            <li
              key={card.key}
              {...(sized
                ? {
                    draggable: !pending,
                    onDragStart: (e: React.DragEvent) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", card.key);
                      setDragging(card.key);
                    },
                    onDragOver: (e: React.DragEvent) => {
                      if (!dragging) return;
                      e.preventDefault();
                      setOver(card.key);
                    },
                    onDrop: (e: React.DragEvent) => {
                      e.preventDefault();
                      if (dragging) onChange((c) => moveCardTo(c, dragging, card.key));
                      setDragging(null);
                      setOver(null);
                    },
                    onDragEnd: () => {
                      setDragging(null);
                      setOver(null);
                    },
                  }
                : {})}
              className={cn(
                "flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2",
                sized && "cursor-grab active:cursor-grabbing",
                dragging === card.key && "opacity-50",
                over === card.key && dragging !== card.key && "bg-accent/10 rounded-md",
              )}
            >
              {sized ? (
                // Pointer hint only: the up and down buttons do the same for everyone else.
                <span aria-hidden title={fill(sized.words.dragHint, name)} className="shrink-0">
                  <GripVertical className="text-muted-foreground size-4" />
                </span>
              ) : null}
              <span
                className={cn(
                  "min-w-0 flex-1 basis-40 text-sm font-semibold",
                  card.hidden && "text-muted-foreground line-through",
                )}
              >
                {name}
              </span>
              {card.mandatory ? <Badge tone="neutral">{labels.alwaysShown}</Badge> : null}
              {card.hidden ? <Badge tone="warning">{labels.hiddenBadge}</Badge> : null}
              {canResize ? (
                <Badge tone="neutral">{card.wide ? sized.words.wide : sized.words.half}</Badge>
              ) : null}
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={fill(labels.moveUp, name)}
                  disabled={i === 0 || pending}
                  onClick={() => move(card.key, -1)}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={fill(labels.moveDown, name)}
                  disabled={i === listed.length - 1 || pending}
                  onClick={() => move(card.key, 1)}
                >
                  <ArrowDown aria-hidden />
                </Button>
                {canResize ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={fill(card.wide ? sized.words.makeHalf : sized.words.makeWide, name)}
                    disabled={pending}
                    onClick={() => onChange((c) => toggleWide(c, card.key))}
                  >
                    {card.wide ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
                  </Button>
                ) : null}
                {card.mandatory ? null : (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={fill(card.hidden ? labels.show : labels.hide, name)}
                    disabled={pending}
                    onClick={() => onChange((c) => toggleCard(c, card.key))}
                  >
                    {card.hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {sized ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{sized.words.addTitle}</h3>
          {hidden.length === 0 ? (
            <p className="text-muted-foreground text-sm">{sized.words.addEmpty}</p>
          ) : (
            <>
              <p className="text-muted-foreground text-sm">{sized.words.addIntro}</p>
              <ul className="flex flex-wrap gap-2">
                {hidden.map((card) => (
                  <li key={card.key}>
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={fill(sized.words.add, nameOf(card.key))}
                      disabled={pending}
                      onClick={() => onChange((c) => addCard(c, card.key))}
                    >
                      <Plus aria-hidden />
                      {nameOf(card.key)}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : null}
    </>
  );
}
