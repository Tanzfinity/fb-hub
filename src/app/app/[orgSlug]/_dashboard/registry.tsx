import type * as React from "react";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import { gates } from "./gates";
import { DashboardHeader } from "./header";
import { ManagerAssistantCard } from "./assistant-card";
import { KeyFiguresCard } from "./key-figures";
import { TodayGlanceCard } from "./today-glance";
import { ChecksWeekCard, CoversForecastCard, RoomsWeekCard } from "./week-charts";
import { HealthByArea, HealthPanel, healthAreas } from "./health-panel";
import { loadHealth } from "./data";
import { KeyPrioritiesCard } from "./key-priorities";
import { TodaysPlanCard } from "./todays-plan";
import { NeedsYouNowCard } from "./needs-you-now";
import { CalendarCard } from "./calendar-card";
import { FoodSafetyCard } from "./food-safety-card";
import { MoreForToday } from "./more-for-today";
import { LastWeekCard } from "./last-week-card";

export type DashCtx = {
  ws: Workspace;
  scope: PropertyScope;
  /** London date, YYYY-MM-DD. */
  today: string;
  /** The calendar's month (YYYY-MM), from `?month=`. */
  month: string;
  /** Other query parameters to keep on the calendar's month links. */
  query: Record<string, string>;
  /**
   * The Manager Assistant card is on the person's layout, so from 768 px its summary and buttons
   * are drawn in the hero (board APP1) and the card itself on phones only.
   */
  heroAssistant?: boolean;
};

export type DashCard = {
  key:
    | "header"
    | "assistant"
    | "health"
    | "key_figures"
    | "priorities"
    | "plan"
    | "health_areas"
    | "covers_forecast"
    | "today_glance"
    | "checks_week"
    | "rooms_week"
    | "last_week"
    | "needs_you_now"
    | "calendar"
    | "food_safety"
    | "more";
  slot:
    | "head"
    | "assistant"
    | "kpi-main"
    | "kpi-side"
    | "plan-main"
    | "plan-side"
    | "insight-main"
    | "insight-side"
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
 * The overview's cards in their fixed order: the approved navy boards (08/12/2026) first, then
 * the existing cards that are not on the boards. The page maps each slot to the grid (and
 * `layout.ts` gives the phone order). Every gate is the one the card's loaders use.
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
  // Operational Health (calculation approved 09/12/2026): always shown; with no areas the
  // person can see, or too few records, it says "No data yet".
  {
    key: "health",
    slot: "kpi-main",
    visible: always,
    Card: async ({ ctx }) => HealthPanel({ health: await loadHealth(ctx.ws, ctx.scope) }),
  },
  // Always: a figure the person cannot see says so in words ("Not connected", "No data").
  { key: "key_figures", slot: "kpi-side", visible: always, Card: KeyFiguresCard },
  { key: "priorities", slot: "plan-main", visible: always, Card: KeyPrioritiesCard },
  {
    key: "plan",
    slot: "plan-side",
    visible: ({ ws }) => gates.checksToday(ws) || gates.events(ws) || gates.shifts(ws),
    Card: TodaysPlanCard,
  },
  {
    key: "health_areas",
    slot: "insight-main",
    visible: ({ ws }) => healthAreas(ws).length > 0,
    Card: async ({ ctx }) =>
      HealthByArea({ ws: ctx.ws, health: await loadHealth(ctx.ws, ctx.scope) }),
  },
  {
    key: "covers_forecast",
    slot: "insight-side",
    visible: ({ ws }) => gates.covers(ws),
    Card: CoversForecastCard,
  },
  {
    key: "today_glance",
    slot: "charts",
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
  { key: "rooms_week", slot: "charts", visible: ({ ws }) => gates.pms(ws), Card: RoomsWeekCard },
  // Performance summary (approved 19/12/2026): last week against the week before.
  { key: "last_week", slot: "wide", visible: ({ ws }) => gates.lastWeek(ws), Card: LastWeekCard },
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
