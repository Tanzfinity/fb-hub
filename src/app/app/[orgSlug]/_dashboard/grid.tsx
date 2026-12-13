import type * as React from "react";
import { cn } from "@/lib/utils";
import type { DashCard } from "./registry";
import { phoneOrderClass } from "./layout";

/**
 * The Overview's grid, given the visible cards and how to render each one (the page wraps each
 * in Suspense with its skeleton). Kept apart from the page so the layout is one piece of code.
 */
export function OverviewGrid({
  cards,
  render,
  phoneOrder = null,
  desktopOrder = null,
  wide = [],
  phoneCards = null,
  phoneOnly = [],
  areas = null,
}: {
  cards: DashCard[];
  render: (card: DashCard) => React.ReactNode;
  /**
   * The person's own card order (customise mode), applied below 768 px where the board is one
   * column; from 768 px the board keeps its approved arrangement. Null: the board's order.
   */
  phoneOrder?: readonly string[] | null;
  /**
   * The person's own order (they saved one in customise mode): every screen follows it, in a
   * two-column flow from 768 px with `wide` cards across both columns. Null: the board.
   */
  desktopOrder?: readonly string[] | null;
  /** Cards shown full width in the person's own arrangement. */
  wide?: readonly string[];
  /**
   * The person's short phone list (approved 12/12/2026; `phoneCardsFor`): below 768 px only these
   * cards show, in this order, under the header. Null: every card, in the phone board's order.
   */
  phoneCards?: readonly string[] | null;
  /** Cards on the phone list that the desktop layout hides: drawn on phones only. */
  phoneOnly?: DashCard[];
  /** "Your areas" (from 768 px), under the greeting and the Manager Assistant card. */
  areas?: React.ReactNode;
}) {
  const phoneOrderOf = phoneCards ?? phoneOrder;
  /** Below 768 px: hidden when the person left it off their phone list (the header always shows). */
  const offPhone = (key: string) => !!phoneCards && key !== "header" && !phoneCards.includes(key);
  const phoneProps = (key: string) => (offPhone(key) ? { "data-phone-off": "true" } : {});
  const phoneOnlyCards = phoneOnly.map((c) => (
    <div
      key={c.key}
      className={cn("min-w-0 empty:hidden md:hidden", phoneOrderClass(c.key, phoneOrderOf))}
    >
      {render(c)}
    </div>
  ));
  if (desktopOrder) {
    const byKey = new Map<string, DashCard>(cards.map((c) => [c.key, c]));
    const ordered = desktopOrder.flatMap((k) => (k === "header" ? [] : (byKey.get(k) ?? [])));
    const full = new Set(wide);
    return (
      <div className="relative isolate flex flex-col gap-5 md:gap-6">
        {cards
          .filter((c) => c.slot === "head")
          .map((c) => (
            <div key={c.key} className="min-w-0 empty:hidden">
              {render(c)}
            </div>
          ))}
        {areas}
        <div data-custom-grid className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
          {ordered.map((c) => (
            <div
              key={c.key}
              className={cn(
                "min-w-0 empty:hidden",
                full.has(c.key) && "md:col-span-2",
                phoneCards && cn(phoneOrderClass(c.key, phoneCards), "md:order-none"),
                offPhone(c.key) && "max-md:hidden",
              )}
              {...phoneProps(c.key)}
            >
              {render(c)}
            </div>
          ))}
          {phoneOnlyCards}
        </div>
      </div>
    );
  }
  const slot = (s: DashCard["slot"]) => cards.filter((c) => c.slot === s);

  const place = (card: DashCard, className?: string) => (
    <div
      key={card.key}
      className={cn(
        "min-w-0 empty:hidden md:order-none",
        phoneOrderClass(card.key, phoneOrderOf),
        offPhone(card.key) && "max-md:hidden",
        className,
      )}
      {...phoneProps(card.key)}
    >
      {render(card)}
    </div>
  );
  /**
   * Two cards side by side from `from` (one column below it); a lone card fills the row. On
   * phones the wrapper is `contents`, so each card takes its place from PHONE_ORDER.
   */
  const pair = (main: DashCard[], side: DashCard[], columns: string, gap = "md:gap-5") => {
    const both = [...main, ...side];
    if (both.length === 0) return null;
    return (
      <div className={cn("contents md:grid md:grid-cols-1", gap, both.length === 2 && columns)}>
        {both.map((c) => place(c))}
      </div>
    );
  };
  const charts = slot("charts");

  return (
    // `relative isolate`: the header's landscape scene is placed against this grid and drawn
    // behind the first cards (from 768 px).
    // The board's grid (1440): greeting; Manager Assistant; Operational Health (1.62fr) beside
    // the four figures; Key Priorities and Today's Plan; Health by Area and Covers Forecast.
    // 768-1279: the health card full width over the figures 2 x 2, the pairs side by side from
    // 1024. Then the cards that are not on the board.
    <div className="relative isolate flex flex-col gap-5 md:gap-6">
      {/* FINAL-dashboard board: the greeting card beside the Manager Assistant from 1280 px. */}
      {/* Board APP1: the hero holds the greeting, the Manager Assistant's summary and buttons
          and "Coming up today"; the Manager Assistant card shows on phones only. */}
      {slot("head").map((c) => place(c))}
      {slot("assistant").map((c) => place(c, "md:hidden"))}
      {areas}
      {pair(
        slot("kpi-main"),
        slot("kpi-side"),
        "xl:grid-cols-[minmax(0,1.62fr)_minmax(0,4fr)]",
        "md:gap-4",
      )}
      {pair(slot("plan-main"), slot("plan-side"), "lg:grid-cols-2")}
      {pair(
        slot("insight-main"),
        slot("insight-side"),
        "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)]",
      )}
      {charts.length ? (
        <div
          className={cn(
            "contents md:grid md:gap-6",
            charts.length > 1 ? "md:grid-cols-2" : "md:grid-cols-1",
            charts.length === 3 && "xl:grid-cols-3",
          )}
        >
          {charts.map((c, i) =>
            place(c, charts.length === 3 && i === 2 ? "md:col-span-2 xl:col-span-1" : undefined),
          )}
        </div>
      ) : null}
      {slot("wide").map((c) => place(c))}
      {pair(
        slot("row4-main"),
        slot("row4-side"),
        "xl:grid-cols-[minmax(0,2.15fr)_minmax(0,1fr)]",
        "md:gap-6",
      )}
      {slot("more").map((c) => place(c))}
      {phoneOnlyCards}
    </div>
  );
}
