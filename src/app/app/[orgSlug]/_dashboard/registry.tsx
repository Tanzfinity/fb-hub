import type * as React from "react";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import { gates } from "./gates";
import { DashboardHeader } from "./header";
import { ManagerAssistantCard } from "./assistant-card";
import { KeyFiguresCard } from "./key-figures";
import { TodayGlanceCard } from "./today-glance";
import { ChecksWeekCard, CoversWeekCard, RoomsWeekCard } from "./week-charts";
import { NeedsYouNowCard } from "./needs-you-now";
import { CalendarCard } from "./calendar-card";
import { FoodSafetyCard } from "./food-safety-card";
import { MoreForToday } from "./more-for-today";

export type DashCtx = {
  ws: Workspace;
  scope: PropertyScope;
  /** London date, YYYY-MM-DD. */
  today: string;
  /** The calendar's month (YYYY-MM), from `?month=`. */
  month: string;
  /** Other query parameters to keep on the calendar's month links. */
  query: Record<string, string>;
};

export type DashCard = {
  key:
    | "header"
    | "assistant"
    | "key_figures"
    | "today_glance"
    | "checks_week"
    | "covers_week"
    | "rooms_week"
    | "needs_you_now"
    | "calendar"
    | "food_safety"
    | "more";
  slot:
    | "head"
    | "assistant"
    | "row1-main"
    | "row1-side"
    | "charts"
    | "wide"
    | "row4-main"
    | "row4-side"
    | "more";
  /** The module and permission gate (the same as the card's loaders). */
  visible: (ctx: DashCtx) => boolean;
  Card: (p: { ctx: DashCtx }) => Promise<React.ReactNode>;
};

const always = () => true;

/**
 * The overview's cards in their fixed order (the approved Dashboard-Final layout). The page
 * maps each slot to the grid. A later plan swaps this order for saved layouts.
 */
export const DASHBOARD_CARDS: DashCard[] = [
  { key: "header", slot: "head", visible: always, Card: DashboardHeader },
  // The same rule as the Assistant's place in the menu (it replaced the header's Ask pill).
  {
    key: "assistant",
    slot: "assistant",
    visible: ({ ws }) => gates.assistant(ws),
    Card: ManagerAssistantCard,
  },
  {
    key: "key_figures",
    slot: "row1-main",
    // Always: the turquoise "Needs you now" card leads the row.
    visible: always,
    Card: KeyFiguresCard,
  },
  {
    key: "today_glance",
    slot: "row1-side",
    visible: ({ ws }) =>
      gates.checksToday(ws) || gates.approvals(ws) || gates.repairs(ws) || gates.labour(ws),
    Card: TodayGlanceCard,
  },
  {
    key: "checks_week",
    slot: "charts",
    visible: ({ ws }) => gates.checksWeek(ws),
    Card: ChecksWeekCard,
  },
  {
    key: "covers_week",
    slot: "charts",
    visible: ({ ws }) => gates.covers(ws),
    Card: CoversWeekCard,
  },
  { key: "rooms_week", slot: "charts", visible: ({ ws }) => gates.pms(ws), Card: RoomsWeekCard },
  { key: "needs_you_now", slot: "wide", visible: always, Card: NeedsYouNowCard },
  {
    key: "calendar",
    slot: "row4-main",
    visible: ({ ws }) => gates.events(ws) || gates.leave(ws),
    Card: CalendarCard,
  },
  {
    key: "food_safety",
    slot: "row4-side",
    visible: ({ ws }) => gates.foodSafety(ws),
    Card: FoodSafetyCard,
  },
  { key: "more", slot: "more", visible: always, Card: MoreForToday },
];
