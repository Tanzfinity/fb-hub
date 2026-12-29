import "server-only";
import { partFailed } from "@/lib/log";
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

/** One month as its own page has it. Null: being worked out. */
const loadOne = cache(
  async (
    ws: Workspace,
    setup: FinanceSetup,
    t: Say,
    place: string | null,
    month: string,
    now: string,
  ): Promise<Omit<GrossLoaded, "months"> | null> => {
    // First, because it brings the month up to date.
    const key = await loadKeyFigures(ws, setup, place, month, now);
    const worked = key && (await loadWorked(ws, place, month));
    if (!worked) return null;
    const rows = key.boxes.find((b) => b.group === "food_drink")?.rows;
    const row = rows?.find((r) => r.key === "fbGrossProfit");
    const share = rows?.find((r) => r.key === "fbGrossMargin");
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
    return { worked, g, why, plan: share?.plan ? { value: share.plan.value } : null, key };
  },
);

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
    const own = await loadOne(ws, setup, t, place, month, now);
    if (!own) return null;
    const months: GrossLoaded["months"] = [];
    // One after the other: the database brings one month of a business up to date at a time.
    for (let i = 1 - TREND; i < 0; i++) {
      const m = addMonths(month, i);
      const x = await loadOne(ws, setup, t, place, m, now).catch((e: unknown) => {
        partFailed("gross profit", e);
        return null;
      });
      months.push({ month: m, g: x?.g ?? null });
    }
    months.push({ month, g: own.g });
    // Months before the business began say nothing.
    const first = months.findIndex((m) => m.g && !m.g.nothing);
    return { ...own, months: first < 0 ? months.slice(-1) : months.slice(first) };
  },
);
