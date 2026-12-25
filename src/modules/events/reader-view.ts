/**
 * Who sees what on the Events screens. A "reader" has no events permission at all and only
 * reads function sheets shared with them: from the issued snapshot and the event row, never
 * from rooms, tasks, organiser details or the working sheet.
 */
import type { EventStatus } from "./constants";

export type EventsAccess = {
  manager: boolean;
  sheets: boolean;
  view: boolean;
  menu: boolean;
  /** Works on invoices and payments, and reads every booking for them. */
  invoices?: boolean;
};

export const EVENT_LIST_VIEWS = ["upcoming", "enquiries", "past", "cancelled"] as const;
export type EventListView = (typeof EVENT_LIST_VIEWS)[number];

/**
 * What the events list offers. Writers and menu holders (events.menu, who attach menus to
 * provisional bookings) and people who invoice see every status: all four views, provisional events under Upcoming and
 * status badges. Everyone else sees confirmed events only. `copy` picks the page wording.
 * Status controls, prices and organiser details stay with managers on the pages themselves.
 */
export function listAccess(a: EventsAccess): {
  views: EventListView[];
  upcomingStatuses: EventStatus[];
  allStatuses: boolean;
  copy: "manager" | "all" | "confirmed";
} {
  const allStatuses = a.manager || a.sheets || a.menu || Boolean(a.invoices);
  return {
    views: allStatuses ? [...EVENT_LIST_VIEWS] : ["upcoming", "past"],
    upcomingStatuses: allStatuses ? ["provisional", "confirmed"] : ["confirmed"],
    allStatuses,
    copy: a.manager ? "manager" : allStatuses ? "all" : "confirmed",
  };
}

export function isReader(a: EventsAccess): boolean {
  return !a.manager && !a.sheets && !a.view && !a.menu && !a.invoices;
}

export function isWriter(a: Pick<EventsAccess, "manager" | "sheets">): boolean {
  return a.manager || a.sheets;
}

/** Where a row in the events list goes: readers open the sheet itself. */
export function eventHref(base: string, eventId: string, reader: boolean): string {
  return reader ? `${base}/${eventId}/sheet` : `${base}/${eventId}`;
}

/**
 * The sheet page's back link. A reader goes back to the events list: the event page would only
 * send them straight back to the sheet.
 */
export function sheetBackHref(base: string, eventId: string, reader: boolean): string {
  return reader ? base : `${base}/${eventId}`;
}

/** What the sheet page shows: the issued sheet, or an empty state when nothing is issued yet. */
export function sheetViewState(chosen: unknown | null): "sheet" | "empty" {
  return chosen ? "sheet" : "empty";
}
