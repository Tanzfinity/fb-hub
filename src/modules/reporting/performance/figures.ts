import type { PropertyLimits, WorkArea } from "@/core/department-limits";
import type { PermissionKey } from "@/core/permissions";
import type { Workspace } from "@/core/tenancy";
import type { Database } from "@/lib/supabase/database.types";
import { labourPercent } from "./compare";

export type SummaryRow = Database["public"]["Functions"]["performance_summary"]["Returns"][number];
export type WasteItem = { name: string; pence: number; quantity: number };

/** One site's figures for a period, or the business total ("total"). Null means not shown. */
export type SiteFigures = {
  locationId: string;
  name: string;
  takings: number | null;
  labour: number | null;
  labourPct: number | null;
  labourUncosted: number | null;
  sickDays: number | null;
  sicknessCost: number | null;
  waste: number | null;
  wasteUncosted: number | null;
  wasteTop: WasteItem[];
  complaints: number | null;
  checksDue: number | null;
  checksMissed: number | null;
};

function wasteItems(json: unknown): WasteItem[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((w) =>
    w && typeof w === "object" && typeof (w as WasteItem).name === "string"
      ? [
          {
            name: (w as WasteItem).name,
            pence: Number((w as WasteItem).pence) || 0,
            quantity: Number((w as WasteItem).quantity) || 0,
          },
        ]
      : [],
  );
}

export function toSiteFigures(row: SummaryRow, name: string): SiteFigures {
  return {
    locationId: row.location_id,
    name,
    takings: row.takings_pence,
    labour: row.labour_pence,
    labourPct: labourPercent(row.labour_pence, row.takings_pence),
    labourUncosted: row.labour_uncosted,
    sickDays: row.sick_days,
    sicknessCost: row.sickness_pence,
    waste: row.waste_pence,
    wasteUncosted: row.waste_uncosted,
    wasteTop: wasteItems(row.waste_top),
    complaints: row.complaints,
    checksDue: row.checks_due,
    checksMissed: row.checks_missed,
  };
}

type NumberKey = {
  [K in keyof SiteFigures]: SiteFigures[K] extends number | null ? K : never;
}[keyof SiteFigures];

/** Sum of a figure over sites; null when no site has it (not shown to this person). */
function sum(rows: SiteFigures[], key: NumberKey): number | null {
  const known = rows.map((r) => r[key]).filter((v): v is number => v != null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

/** The business total of the sites this person can see. */
export function summariseBusiness(rows: SiteFigures[], name = ""): SiteFigures {
  const items = new Map<string, WasteItem>();
  for (const w of rows.flatMap((r) => r.wasteTop)) {
    const had = items.get(w.name);
    items.set(w.name, {
      name: w.name,
      pence: (had?.pence ?? 0) + w.pence,
      quantity: (had?.quantity ?? 0) + w.quantity,
    });
  }
  const takings = sum(rows, "takings");
  const labour = sum(rows, "labour");
  return {
    locationId: "total",
    name,
    takings,
    labour,
    labourPct: labourPercent(labour, takings),
    labourUncosted: sum(rows, "labourUncosted"),
    sickDays: sum(rows, "sickDays"),
    sicknessCost: sum(rows, "sicknessCost"),
    waste: sum(rows, "waste"),
    wasteUncosted: sum(rows, "wasteUncosted"),
    wasteTop: [...items.values()]
      .sort((a, b) => b.pence - a.pence || b.quantity - a.quantity || a.name.localeCompare(b.name))
      .slice(0, 3),
    complaints: sum(rows, "complaints"),
    checksDue: sum(rows, "checksDue"),
    checksMissed: sum(rows, "checksMissed"),
  };
}

/** How each figure shows for this person: a value, a note in its place, or not at all. */
export type FigureState = "shown" | "verify" | "off" | "hidden";
export type MeasureKey =
  "labourPct" | "labour" | "sickDays" | "sicknessCost" | "waste" | "complaints" | "checksMissed";
export type Measure = {
  key: MeasureKey;
  unit: "pence" | "pct" | "count";
  value: (f: SiteFigures) => number | null;
};

export const MEASURES: Measure[] = [
  { key: "labourPct", unit: "pct", value: (f) => f.labourPct },
  { key: "labour", unit: "pence", value: (f) => f.labour },
  { key: "sickDays", unit: "count", value: (f) => f.sickDays },
  { key: "sicknessCost", unit: "pence", value: (f) => f.sicknessCost },
  { key: "waste", unit: "pence", value: (f) => f.waste },
  { key: "complaints", unit: "count", value: (f) => f.complaints },
  { key: "checksMissed", unit: "count", value: (f) => f.checksMissed },
];

/** Which area a figure's permission counts for; anywhere it counts, the figure shows. */
const FIGURE_AREA: Record<string, WorkArea> = {
  "takings.manage": "whole_property",
  "stock.manage": "stock",
  "rota.manage": "rota_property",
};

/** `can` for figureStates(): a permission only where the work is this person's. */
export function performanceCan(
  ws: Pick<Workspace, "permissions">,
  limits: Pick<PropertyLimits, "covers">,
) {
  return (key: string) =>
    ws.permissions.has(key as PermissionKey) &&
    (!FIGURE_AREA[key] || limits.covers(FIGURE_AREA[key], null));
}

/**
 * The same rules as the database function (which is the real check): pay figures need HR & Pay,
 * pay.manage and two-step sign-in; takings need Rota and takings.manage; sick days Rota and rota.manage; waste
 * Stock and stock.manage; complaints Incidents; checks Daily Operations.
 */
export function figureStates(access: {
  can: (key: string) => boolean;
  module: (key: string) => boolean;
  orgModule: (key: string) => boolean;
  aal2: boolean;
}): Record<MeasureKey, FigureState> {
  const pay = (needs: string): FigureState =>
    !access.can("pay.manage") || !access.module(needs)
      ? "hidden"
      : !access.module("hr_pay")
        ? access.orgModule("hr_pay")
          ? "hidden"
          : "off"
        : access.aal2
          ? "shown"
          : "verify";
  const takings = access.module("rota") && access.can("takings.manage");
  const labour = pay("time_attendance");
  const onOff = (mod: string): FigureState => (access.module(mod) ? "shown" : "off");
  return {
    labourPct: takings ? labour : "hidden",
    labour,
    sickDays: access.module("rota") && access.can("rota.manage") ? "shown" : "hidden",
    sicknessCost: pay("rota"),
    waste: !access.can("stock.manage")
      ? "hidden"
      : access.module("stock")
        ? "shown"
        : access.orgModule("stock")
          ? "hidden"
          : "off",
    complaints: onOff("incidents"),
    checksMissed: onOff("daily_operations"),
  };
}

/**
 * The figures whose own page this person can open. A figure they cannot see gets no link, and both
 * sickness figures lead to a pay page, which needs what the cost of sickness needs and Staff.
 */
export function openFigures(
  states: Record<MeasureKey, FigureState>,
  module: (key: string) => boolean,
): Set<MeasureKey> {
  const open = (k: MeasureKey) => states[k] === "shown" || states[k] === "verify";
  const sickness = open("sicknessCost") && module("staff");
  return new Set(
    (Object.keys(states) as MeasureKey[]).filter((k) =>
      k === "sickDays" || k === "sicknessCost" ? sickness && open(k) : open(k),
    ),
  );
}

/** The Overview "Last week" card's five figures, in order. */
const CARD_KEYS: MeasureKey[] = ["labourPct", "sickDays", "waste", "complaints", "checksMissed"];

/** The card's figures the person may see (a figure that needs a step first stays, with its note). */
export function cardMeasures(states: Record<MeasureKey, FigureState>): Measure[] {
  return CARD_KEYS.filter((k) => states[k] !== "hidden").map((k) =>
    MEASURES.find((m) => m.key === k)!,
  );
}

/**
 * A period with nothing recorded at all: the business was not using the app then. The database
 * answers 0 for it, which is not a figure to compare with.
 */
export function noFigures(f: SiteFigures): boolean {
  return [
    f.takings,
    f.labour,
    f.labourUncosted,
    f.sickDays,
    f.sicknessCost,
    f.waste,
    f.wasteUncosted,
    f.complaints,
    f.checksDue,
  ].every((v) => !v);
}
