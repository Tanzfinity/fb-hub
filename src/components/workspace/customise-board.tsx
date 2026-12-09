"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { resetPreference, savePreference } from "@/core/workspace-prefs-actions";
import { layoutDoc, moveCard, toggleCard, type EditableCard } from "@/core/workspace-customise";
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
};

const fill = (template: string, card: string) => template.replace("{card}", card);

/**
 * Customise mode for a page of cards: move cards up or down and hide or show them, then save
 * (one save per change set, through savePreference). Buttons only, no dragging, so it works
 * with a keyboard, a screen reader and one finger (WCAG 2.2 2.5.7). The list only ever holds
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
  children,
}: {
  orgSlug: string;
  surface: string;
  cards: EditableCard[];
  /** Card key → its name, as shown in the list. */
  names: Record<string, string>;
  labels: CustomiseLabels;
  placement?: "top" | "bottom";
  children: React.ReactNode;
}) {
  const [editing, setEditing] = React.useState(false);
  const [cards, setCards] = React.useState(initial);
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

  const save = () => run(() => savePreference({ orgSlug, surface, doc: layoutDoc(cards) }));
  const reset = () => run(() => resetPreference({ orgSlug, surface }));

  const openButton = (
    <div className={cn("flex justify-end", placement === "bottom" && "pt-2")}>
      <Button
        id={openId}
        type="button"
        variant="ghost"
        onClick={() => {
          setCards(initial);
          setStatus(null);
          setEditing(true);
        }}
      >
        <SlidersHorizontal aria-hidden />
        {labels.open}
      </Button>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {status?.tone === "success" ? status.text : ""}
      </p>
      {editing ? (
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
            <ol className="divide-border flex flex-col divide-y">
              {cards.map((card, i) => {
                const name = names[card.key] ?? card.key;
                return (
                  <li
                    key={card.key}
                    className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2"
                  >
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
                    <span className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={fill(labels.moveUp, name)}
                        disabled={i === 0 || pending}
                        onClick={() => setCards((c) => moveCard(c, card.key, -1))}
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={fill(labels.moveDown, name)}
                        disabled={i === cards.length - 1 || pending}
                        onClick={() => setCards((c) => moveCard(c, card.key, 1))}
                      >
                        <ArrowDown aria-hidden />
                      </Button>
                      {card.mandatory ? null : (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={fill(card.hidden ? labels.show : labels.hide, name)}
                          disabled={pending}
                          onClick={() => setCards((c) => toggleCard(c, card.key))}
                        >
                          {card.hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
                        </Button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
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
      ) : placement === "top" ? (
        openButton
      ) : null}
      {children}
      {!editing && placement === "bottom" ? openButton : null}
    </div>
  );
}
