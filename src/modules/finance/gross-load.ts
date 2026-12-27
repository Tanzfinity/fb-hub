import "server-only";
import { cache } from "react";
import type { Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import { grossProfit, type GrossProfit, type WorkedMonth } from "./gross-profit";
import { loadKeyFigures, type KeyLoaded } from "./key-load";
import { whyWords } from "./key-words";
import { addMonths } from "./months";
import type { Say } from "./pl-words";
import type { FinanceSetup } from "./setup";

/** Months of the box with the last margins, the one on show with them. */
const TREND = 4;

async function loadWorked(ws: Workspace, place: string | null, month: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_gross_profit", {
    p_org: ws.organisation.id,
    p_location: place,
    p_month: month,
  });
  if (error?.code === "55P03") return null;
  if (error) throw new Error(`The gross profit did not load (${error.code})`);
  return data as unknown as WorkedMonth;
}

export type GrossLoaded = {
  worked: WorkedMonth;
  g: GrossProfit;
  /** Why both together have no gross profit, in the words of Key figures. */
  why: string | null;
  /** The budget's share; null: no budget with it. */
  plan: { value: number | null } | null;
  key: KeyLoaded;
  /** Oldest first, the month on show last; null: a month that did not load. */
  months: { month: string; g: GrossProfit | null }[];
};

/** The one way to the gross profit: the page and its download. The amounts are those of Key figures. Null: being worked out. */
export const loadGross = cache(
  async (
    ws: Workspace,
    setup: FinanceSetup,
    t: Say,
    place: string | null,
    month: string,
    now: string,
  ): Promise<GrossLoaded | null> => {
    // First, because it brings the month up to date.
    const key = await loadKeyFigures(ws, setup, place, month, now);
    if (!key) return null;
    const earlier = Array.from({ length: TREND - 1 }, (_, i) => addMonths(month, i - TREND + 1));
    const [worked, ...before] = await Promise.all([
      loadWorked(ws, place, month),
      ...earlier.map((m) =>
        loadWorked(ws, place, m).then(
          (x) => x && grossProfit(x),
          (e: unknown) => {
            console.error("gross profit", e);
            return null;
          },
        ),
      ),
    ]);
    if (!worked) return null;
    const row = key.boxes
      .find((b) => b.group === "food_drink")
      ?.rows.find((r) => r.key === "fbGrossProfit");
    const share = key.boxes
      .find((b) => b.group === "food_drink")
      ?.rows.find((r) => r.key === "fbGrossMargin");
    const names = [...setup.locations, ...setup.closed_locations];
    const why = row?.now.why
      ? whyWords(t, row.now.why, (id) => names.find((l) => l.id === id)?.name ?? "")
      : null;
    const g = grossProfit(worked);
    // What Key figures can't show isn't shown here either.
    if (why)
      g.columns = g.columns.map((c) =>
        c.key === "together" ? { ...c, profit: null, margin: null } : c,
      );
    const months = [...earlier.map((m, i) => ({ month: m, g: before[i] })), { month, g }];
    // Months before the business began say nothing.
    const first = months.findIndex((m) => m.g && !m.g.nothing);
    return {
      worked,
      g,
      why,
      plan: share?.plan ? { value: share.plan.value } : null,
      key,
      months: first < 0 ? months.slice(-1) : months.slice(first),
    };
  },
);
