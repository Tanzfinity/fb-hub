/**
 * Who sees what on the Events screens. A "reader" has no events permission at all and only
 * reads function sheets shared with them: from the issued snapshot and the event row, never
 * from rooms, tasks, organiser details or the working sheet.
 */
export type EventsAccess = { manager: boolean; sheets: boolean; view: boolean; menu: boolean };

export function isReader(a: EventsAccess): boolean {
  return !a.manager && !a.sheets && !a.view && !a.menu;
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
