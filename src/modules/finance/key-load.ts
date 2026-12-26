import "server-only";
import type { Workspace } from "@/core/tenancy";
import { loadPlan, type PlanView } from "./budget-load";
import { loadCounts, type FinanceRows } from "./data";
import { keyFigures } from "./key-figures";
import type { KeyBox } from "./key-words";
import type { PlView } from "./profit-loss";
import { loadView } from "./profit-loss-load";
import { lineStateAt, type FinanceSetup } from "./setup";

export type KeyLoaded = { boxes: KeyBox[]; data: FinanceRows; view: PlView; plan: PlanView | null };

/** The one way to the key figures: the page and its download. Null while the month is being worked out. */
export async function loadKeyFigures(
  ws: Workspace,
  setup: FinanceSetup,
  place: string | null,
  month: string,
  /** This month: not over yet. */
  now: string,
): Promise<KeyLoaded | null> {
  const [loaded, plan, counts] = await Promise.all([
    loadView(ws, setup, place, { from: month, to: month }),
    loadPlan(ws, place, { from: month, to: month }, { seesPay: setup.sees_pay, part: null }),
    loadCounts(ws, place, month),
  ]);
  if (!loaded) return null;
  const places = [...setup.locations, ...setup.closed_locations];
  const boxes = keyFigures({
    view: loaded.view,
    rows: loaded.data.rows,
    plan: plan?.view ?? null,
    drivers: plan?.drivers.filter((d) => d.month === month) ?? [],
    counts,
    month,
    open: month >= now,
    place,
    without: (id, line) =>
      lineStateAt(places.find((l) => l.id === id)?.line_choices ?? [], line, month) === "not_used",
  });
  return { boxes, data: loaded.data, view: loaded.view, plan };
}
