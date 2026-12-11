/**
 * What each Food & Beverage hub (Restaurant, Kitchen, Bar & drinks) shows: its buttons, its
 * figures and its cards, in board order. A hub only gathers pages that already exist; each part
 * needs the same module and permission as the page it opens, so nothing appears that the person
 * could not open elsewhere. RLS still decides the rows. Pure.
 */
export type HubKind = "restaurant" | "kitchen" | "bar";

export type HubGates = {
  /** Daily Operations on (today's checklists). */
  checks: boolean;
  /** Food Safety on, with record or manage. */
  foodSafety: boolean;
  /** Issues on. */
  incidents: boolean;
  handovers: boolean;
  /** Rota on, with rota.view. */
  shifts: boolean;
  /** Covers forecasts (rota managers). */
  covers: boolean;
  /** Events on, with events.manage or events.sheets. */
  events: boolean;
  /** Stock on, with count or manage. */
  stock: boolean;
  /** Stock managers record waste and deliveries. */
  stockManage: boolean;
  allergens: boolean;
};

export type HubAction =
  | "startChecks"
  | "logIssue"
  | "handover"
  | "recordTemperature"
  | "recordDelivery"
  | "startBarSetUp"
  | "recordWaste";

export type HubKpi =
  | "covers"
  | "bookings"
  | "team"
  | "checks"
  | "issues"
  | "temperatures"
  | "deliveries"
  | "cleaning"
  | "stock"
  | "till";

export type HubCard =
  | "checks"
  | "allergens"
  | "issues"
  | "team"
  | "events"
  | "temperatures"
  | "deliveries"
  | "cleaning"
  | "recipes"
  | "stock"
  | "haccp";

export type HubPlan = { actions: HubAction[]; kpis: HubKpi[]; cards: HubCard[]; empty: boolean };

/** Bookings and till sales have no connection yet: they always say "Not connected". */
const NOT_CONNECTED = new Set<HubKpi>(["bookings", "till"]);

export function hubPlan(kind: HubKind, g: HubGates): HubPlan {
  const kitchenDeliveries = g.foodSafety;
  const barDeliveries = g.stockManage;
  const action: Record<HubAction, boolean> = {
    startChecks: g.checks,
    logIssue: g.incidents,
    handover: g.handovers,
    recordTemperature: g.foodSafety,
    recordDelivery: kind === "bar" ? barDeliveries : kitchenDeliveries,
    startBarSetUp: g.checks,
    recordWaste: g.stockManage,
  };
  const kpi: Record<HubKpi, boolean> = {
    covers: g.covers,
    bookings: true,
    team: g.shifts,
    checks: g.checks,
    issues: g.incidents,
    temperatures: g.foodSafety,
    deliveries: kind === "bar" ? barDeliveries : kitchenDeliveries,
    cleaning: g.foodSafety,
    stock: g.stock,
    till: true,
  };
  const card: Record<HubCard, boolean> = {
    checks: g.checks,
    allergens: g.allergens,
    issues: g.incidents,
    team: g.shifts,
    events: g.events,
    temperatures: g.foodSafety,
    deliveries: kind === "bar" ? barDeliveries : kitchenDeliveries,
    cleaning: g.foodSafety,
    recipes: g.allergens,
    stock: g.stock,
    haccp: g.foodSafety,
  };
  const order = {
    restaurant: {
      actions: ["startChecks", "logIssue", "handover"],
      kpis: ["covers", "bookings", "team", "checks", "issues"],
      cards: ["checks", "allergens", "issues", "team", "events"],
    },
    kitchen: {
      actions: ["recordTemperature", "recordDelivery"],
      kpis: ["temperatures", "deliveries", "cleaning", "stock"],
      cards: ["temperatures", "deliveries", "cleaning", "recipes", "team", "stock", "haccp"],
    },
    bar: {
      actions: ["startBarSetUp", "recordWaste", "recordDelivery"],
      kpis: ["stock", "deliveries", "checks", "till"],
      cards: ["stock", "deliveries", "checks", "allergens", "team", "events"],
    },
  } satisfies Record<HubKind, { actions: HubAction[]; kpis: HubKpi[]; cards: HubCard[] }>;
  const o = order[kind];
  const actions = o.actions.filter((a) => action[a]);
  const kpis = o.kpis.filter((k) => kpi[k]);
  const cards = o.cards.filter((c) => card[c]);
  return {
    actions,
    kpis,
    cards,
    empty: !actions.length && !cards.length && kpis.every((k) => NOT_CONNECTED.has(k)),
  };
}

export type StockRow = { id: string; name: string; on_hand: number; reorder_level: number | null };

/** Items at or below their reorder level, or with none left, emptiest first. */
export function lowStock<T extends StockRow>(items: T[]): T[] {
  const fill = (i: StockRow) =>
    i.on_hand <= 0 || !i.reorder_level ? 0 : i.on_hand / i.reorder_level;
  return items
    .filter((i) => i.on_hand <= 0 || (i.reorder_level !== null && i.on_hand <= i.reorder_level))
    .sort((a, b) => fill(a) - fill(b) || a.name.localeCompare(b.name, "en-GB"));
}
