import "server-only";
import type { Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { loadRows, type FinanceRows } from "./data";
import { monthOf } from "./months";
import { buildView, type Part, type PlView } from "./profit-loss";
import { locationsIn, type FinanceSetup } from "./setup";

export type Loaded = { data: FinanceRows; view: PlView };

/** The one way to the figures: the page, the reports and every download. Null while the months are being worked out. */
export async function loadView(
  ws: Workspace,
  setup: FinanceSetup,
  place: string | null,
  period: { from: string; to: string },
  part: Part | null = null,
): Promise<Loaded | null> {
  const data = await loadRows(ws, place, period.from, period.to);
  if (!data) return null;
  const view = buildView(data.rows, {
    place,
    part,
    seesPay: setup.sees_pay,
    open: period.to >= monthOf(londonToday()),
    inUse: (month) => (place === null ? locationsIn(setup, month).map((l) => l.id) : [place]),
  });
  return { data, view };
}
