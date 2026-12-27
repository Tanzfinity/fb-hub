import "server-only";
import { cache } from "react";
import { departmentCover } from "@/core/department-kind";
import { can, type Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { eventsWorkspace } from "@/modules/events/access";
import { loadInvoiceList } from "@/modules/events/invoices/data";
import { loadMonth, loadOwed, loadRows } from "@/modules/finance/data";
import { addMonths } from "@/modules/finance/months";
import { monthGaps } from "@/modules/finance/month-gaps";
import { owedGroups } from "@/modules/finance/payments";
import type { FinanceSetup } from "@/modules/finance/setup";
import type { Loaded } from "../../_dashboard/data";
import { eventMoney, monthsToClose } from "./work";

export type EventMoney = ReturnType<typeof eventMoney>;

/** Event invoices of the properties where this person may work with them; hidden when there is none. */
async function loadEvents(
  ws: Workspace,
  setup: FinanceSetup,
  today: string,
): Promise<Loaded<ReturnType<typeof eventMoney>>> {
  if (!ws.enabledModules.has("events") || !can(ws, "events.invoices"))
    return { data: null, error: "hidden" };
  const cover = await departmentCover(ws);
  const mine = setup.locations.filter((l) => !eventsWorkspace(ws, cover, l.id).limited);
  if (!mine.length) return { data: null, error: "hidden" };
  const supabase = await createClient();
  const lists = await Promise.all(
    mine.map((l) => loadInvoiceList(supabase, ws.organisation.id, l.id)),
  );
  return lists.some((l) => l.failed)
    ? { data: null, error: "failed" }
    : {
        data: eventMoney(
          lists.flatMap((l) => l.invoices),
          today,
        ),
        error: null,
      };
}

export type ToClose = {
  month: string;
  /** null: it is being worked out, or its last figures are not in yet. */
  missing: number | null;
};
/**
 * Ended months that are not closed, and what each still needs. Null: another request is working the months out.
 * After the month on show, because the database works on one month of a business at a time.
 */
export const loadToClose = cache(
  async (ws: Workspace, setup: FinanceSetup, now: string, shown: string) => {
    await loadMonth(ws, setup, shown);
    const places = setup.whole_business ? [null] : setup.locations.map((l) => l.id);
    // As last worked out: only the few months that are left are brought up to date.
    const rows = await Promise.all(
      places.map((p) => loadRows(ws, p, addMonths(now, -6), addMonths(now, -1), false)),
    );
    if (rows.some((r) => !r)) return null;
    const { first, more } = monthsToClose(
      rows.flatMap((r) => r!.months),
      now,
    );
    const list: ToClose[] = [];
    for (const month of first) {
      const loaded = await loadMonth(ws, setup, month);
      const gaps = loaded && monthGaps(setup, loaded, month);
      list.push({
        month,
        missing: loaded?.current ? [...gaps!.counts.values()].reduce((n, c) => n + c, 0) : null,
      });
    }
    return { list, more };
  },
);

/** Where stock has to be counted in the last days of the month; only where the business counts it. Null: it did not load. */
export async function loadStockDue(ws: Workspace) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_stock_due", { p_org: ws.organisation.id });
  if (error) {
    console.error("stock to count", error.code);
    return null;
  }
  return data;
}

/** What is to be paid and what events owe. Once for a page: the answer and the lists below it use the same. */
export const loadMoney = cache(async (ws: Workspace, setup: FinanceSetup) => {
  const today = londonToday();
  const [owed, events] = await Promise.all([
    setup.settings.payments_from
      ? loadOwed(ws, null).catch((e: unknown) => {
          console.error("bills to pay", e);
          return "failed" as const;
        })
      : null,
    loadEvents(ws, setup, today),
  ]);
  return { bills: Array.isArray(owed) ? owedGroups(owed, today) : owed, events };
});
