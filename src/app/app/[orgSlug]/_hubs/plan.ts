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
  /** Daily Operations on, with fnb.prep or fnb.prep_manage. */
  prep: boolean;
  /** Daily Operations on (everyone at the property sees the 86 board). */
  eightySix: boolean;
  /** Daily Operations on, with fnb.refusals_record or fnb.refusals_view. */
  refusals: boolean;
};

export type HubAction =
  | "startChecks"
  | "logIssue"
  | "handover"
  | "recordTemperature"
  | "recordDelivery"
  | "startBarSetUp"
  | "recordRefusal"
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
  | "till"
  | "prep"
  | "eightySix"
  | "refusals";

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
  | "haccp"
  | "prep"
  | "eightySix"
  | "refusals";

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
    recordRefusal: g.refusals,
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
    prep: g.prep,
    eightySix: g.eightySix,
    refusals: g.refusals,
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
    prep: g.prep,
    eightySix: g.eightySix,
    refusals: g.refusals,
  };
  const order = {
    restaurant: {
      actions: ["startChecks", "logIssue", "handover"],
      kpis: ["covers", "bookings", "team", "checks", "issues", "eightySix"],
      cards: ["checks", "eightySix", "allergens", "issues", "team", "events", "refusals"],
    },
    kitchen: {
      actions: ["recordTemperature", "recordDelivery"],
      kpis: ["prep", "temperatures", "deliveries", "cleaning", "stock", "eightySix"],
      cards: [
        "prep",
        "eightySix",
        "temperatures",
        "deliveries",
        "cleaning",
        "recipes",
        "team",
        "stock",
        "haccp",
      ],
    },
    bar: {
      actions: ["startBarSetUp", "recordRefusal", "recordWaste", "recordDelivery"],
      kpis: ["stock", "deliveries", "checks", "eightySix", "refusals", "till"],
      cards: [
        "stock",
        "eightySix",
        "deliveries",
        "checks",
        "refusals",
        "allergens",
        "team",
        "events",
      ],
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

/** The kind of department each page is for (never its name). */
const HUB_DEPARTMENT: Record<HubKind, string> = {
  restaurant: "foh",
  kitchen: "kitchen",
  bar: "bar",
};

/** A checklist that names a department. */
export type CheckHome = { id: string; department_id: string | null };

/**
 * Today's checklists that belong on a hub: its own department's, and those that name no
 * department, which are for the whole property. Another department's stay on the Checklists page.
 */
export function hubChecks<T extends { template_id: string }>(
  kind: HubKind,
  checks: T[],
  homes: CheckHome[],
  departments: { id: string; kind: string }[],
): (T & { own: boolean })[] {
  const kindOf = new Map(departments.map((d) => [d.id, d.kind]));
  const own = new Map(
    homes.map((h) => [h.id, kindOf.get(h.department_id ?? "") === HUB_DEPARTMENT[kind]]),
  );
  return checks.flatMap((c) =>
    own.get(c.template_id) === false ? [] : [{ ...c, own: own.has(c.template_id) }],
  );
}
