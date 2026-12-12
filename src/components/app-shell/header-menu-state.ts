import type { HeaderAreaKey } from "./header-areas";

/**
 * Which header dropdown is open (one at a time: the 8 areas, All pages and Regulatory), as a pure
 * reducer so the keyboard rules are tested without a browser: Esc closes and hands focus back to
 * the button; an outside click or following a link closes without moving focus.
 */
export type MenuState = { open: string | null; returnFocusTo: string | null };
export type MenuEvent =
  { type: "toggle"; id: string } | { type: "escape" } | { type: "outside" } | { type: "navigated" };

export const CLOSED: MenuState = { open: null, returnFocusTo: null };

export function menuReducer(state: MenuState, event: MenuEvent): MenuState {
  switch (event.type) {
    case "toggle":
      return state.open === event.id ? CLOSED : { open: event.id, returnFocusTo: null };
    case "escape":
      return state.open ? { open: null, returnFocusTo: state.open } : state;
    case "outside":
    case "navigated":
      return state.open ? CLOSED : state;
  }
}

/** A "Needs you" item in a dropdown (from the Action Centre, loaded when the dropdown opens). */
export type NeedsYouItem = { title: string; detail: string; href: string; urgent: boolean };
export type NeedsYouState =
  { status: "loading" } | { status: "error" } | { status: "ready"; items: NeedsYouItem[] };

/** The header's words, from `app.header` and `app.nav.lines` in the messages file. */
export type HeaderLabels = {
  areasLabel: string;
  short: Record<HeaderAreaKey, string>;
  names: Record<HeaderAreaKey, string>;
  /** "{area} pages" */
  pagesOf: string;
  needsYou: string;
  nothingNeedsYou: string;
  loading: string;
  loadError: string;
  retry: string;
  /** "Open {area} dashboard" */
  openDashboard: string;
  allPages: string;
  allPagesTitle: string;
  /** The tag on areas that are not built yet. */
  soon: string;
  /** The heading over Properties & departments, Settings & permissions and Help. */
  businessLinks: string;
  findPage: string;
  findPagePlaceholder: string;
  noMatches: string;
  dashboard: string;
  needsSummaryOne: string;
  /** "{count} things need you" */
  needsSummaryMany: string;
  /** " · {urgent} urgent" */
  urgentPart: string;
  newTab: string;
  /** A page's grey line, by its icon name. */
  lines: Record<string, string>;
  regulatory: {
    button: string;
    heading: string;
    open: string;
    note: string;
    feed: string;
    feedLine: string;
    library: string;
    libraryLine: string;
    licences: string;
    licencesLine: string;
    settings: string;
    settingsLine: string;
  };
};

export const fill = (template: string, area: string) => template.replace("{area}", area);
