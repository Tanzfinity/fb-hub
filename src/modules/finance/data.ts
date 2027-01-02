import "server-only";
import { cache } from "react";
import type { PostgrestError } from "@supabase/supabase-js";
import type { Workspace } from "@/core/tenancy";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { MonthRow } from "./missing";
import { soFarSchema, type SoFar } from "./month-so-far";
import { addMonths, monthsBetween } from "./months";
import { unenteredRows, type Unentered } from "./profit-loss";
import { locationsIn, type FinanceSetup } from "./setup";
import type { FinRow } from "./statement";

type Rows<F extends "fin_bills" | "fin_regular_costs" | "fin_sales"> =
  Database["public"]["Functions"][F]["Returns"][number];
export type Bill = Rows<"fin_bills">;
export type RegularCost = Rows<"fin_regular_costs">;
export type TypedSales = Rows<"fin_sales">;

/** Nothing here is shown as empty when it failed to load: a missing list would read as "no costs". */
function must<T>(
  what: string,
  { data, error }: { data: T | null; error: PostgrestError | null },
): T {
  if (error || data === null) throw new Error(`${what} did not load (${error?.code ?? "no data"})`);
  return data;
}

/** The set-up and the properties this person can use in Finance. */
export const loadSetup = cache(async (ws: Workspace): Promise<FinanceSetup> => {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_setup", { p_org: ws.organisation.id });
  return must("The Finance set-up", result) as unknown as FinanceSetup;
});

export type FinanceMonth = {
  rows: MonthRow[];
  /** When the oldest of them was worked out; null when there are none. */
  workedOutAt: string | null;
  /** False: something newer may be missing. Nothing may then be called complete. */
  current: boolean;
  /** Days without takings, by property. */
  days: Map<string, { day: string; sales: string[] }[]>;
  /** Budgeted costs that nobody entered. */
  unentered: Unentered[];
  /** The places (null: the business itself) whose month is closed. */
  closed: (string | null)[];
  /** Those of them with a record that has changed since. */
  changed: (string | null)[];
};
/** How often one page waits while another person's request works the month out, and for how long each time. */
const WAITS = 3;
const WAIT = 700;

/**
 * Asks the database to work out what is newer than its rows, one month after another: it works on one month of a
 * business at a time. False when any of them could not be done.
 */
export async function bringUpToDate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  p_org: string,
  places: (string | null)[],
  months: string[],
): Promise<boolean> {
  let current = true;
  let waits = WAITS;
  for (const p_month of months)
    for (const p_location of places) {
      const ask = async () => {
        const { data, error } = await supabase.rpc("fin_refresh", { p_org, p_location, p_month });
        return error ? null : data;
      };
      let answer = await ask();
      for (; answer === "running" && waits > 0; waits--) {
        await new Promise((done) => setTimeout(done, WAIT));
        answer = await ask();
      }
      if (answer !== "worked_out" && answer !== "recent") current = false;
    }
  return current;
}

/** Once for a page, also when several of its parts ask at the same time. `places` and `months`: joined with a space, "" the business. */
const refreshed = cache(async (org: string, places: string, months: string) =>
  bringUpToDate(
    await createClient(),
    org,
    places.split(" ").map((p) => p || null),
    months.split(" "),
  ),
);
const refreshOnce = (org: string, places: (string | null)[], months: string[]) =>
  places.length === 0
    ? Promise.resolve(true)
    : refreshed(org, places.map((p) => p ?? "").join(" "), months.join(" "));
/** Budgeted costs without anything entered: names of lines, never an amount. */
async function loadUnentered(
  ws: Workspace,
  place: string | null,
  from: string,
  to: string,
): Promise<Unentered[]> {
  const supabase = await createClient();
  const result = await fetchAll((first, last) =>
    supabase
      .rpc("fin_unentered", {
        p_org: ws.organisation.id,
        p_location: place,
        p_from: from,
        p_to: to,
      })
      .order("month")
      .order("location_id")
      .order("line")
      .order("area")
      .range(first, last),
  );
  return must("The budgeted costs", result) as Unentered[];
}

/** The whole business at once, or every property that the person covers. */
const placesIn = (setup: FinanceSetup, month: string) =>
  setup.whole_business ? [null] : locationsIn(setup, month).map((l) => l.id);
/** Works a month out for every place of the overview, before any part of the page reads it. */
export const refreshMonth = (ws: Workspace, setup: FinanceSetup, month: string) =>
  refreshOnce(ws.organisation.id, placesIn(setup, month), [month]);

/**
 * What each line of a month is, without the amounts: the list of what is missing never holds a figure, so it cannot show pay
 * or profit by accident. The month is worked out first when records are newer than its rows (public.fin_refresh()
 * decides; nothing is done when it was just now). Null while another request holds the month.
 */
export const loadMonth = cache(async function loadMonth(
  ws: Workspace,
  setup: FinanceSetup,
  month: string,
): Promise<FinanceMonth | null> {
  const supabase = await createClient();
  const p_org = ws.organisation.id;
  const properties = locationsIn(setup, month).map((l) => l.id);
  const places = placesIn(setup, month);

  const current = await refreshMonth(ws, setup, month);

  const [results, missing, unentered] = await Promise.all([
    Promise.all(
      places.map((place) =>
        fetchAll((from, to) =>
          supabase
            .rpc("fin_profit_and_loss", { p_org, p_location: place, p_from: month, p_to: month })
            .order("location_id")
            .order("line")
            .order("area")
            .range(from, to),
        ),
      ),
    ),
    Promise.all(
      properties.map((p_location) =>
        supabase.rpc("fin_missing_days", { p_org, p_location, p_month: month }),
      ),
    ),
    Promise.all(places.map((place) => loadUnentered(ws, place, month, month))),
  ]);
  if (results.some((r) => r.error?.code === "55P03")) return null;
  const all = results.flatMap((r) => must("The month", r));
  const times = all.flatMap((r) => (r.worked_out_at ? [r.worked_out_at] : []));
  return {
    rows: all.map(({ location_id, area, line, status, source }) => ({
      location_id,
      area,
      line,
      status,
      source,
    })),
    workedOutAt: times.sort().at(0) ?? null,
    current,
    days: new Map(properties.map((id, i) => [id, must("The days without takings", missing[i])])),
    unentered: unentered.flat(),
    closed: [...new Set(all.flatMap((r) => (r.month_status === "locked" ? [r.location_id] : [])))],
    changed: [...new Set(all.flatMap((r) => (r.changed_since_lock ? [r.location_id] : [])))],
  };
});

export type PlaceMonth = {
  place: string | null;
  month: string;
  status: "open" | "provisional" | "locked";
  /** When it was closed, or when its figures were worked out. */
  at: string | null;
  /** Closed, and a record has changed since. */
  changed: boolean;
  /** Closed with this many days without takings. */
  days: number;
  /**
   * What people with "See wage totals" were given of this month: nothing yet, its wages (they read them now), some parts of them without the
   * total, only that they are hidden, or any of these until it was reopened: then they are hidden for good.
   */
  totals: "none" | "shown" | "partly" | "hidden" | "ended";
};
export type FinanceRows = {
  rows: FinRow[];
  months: PlaceMonth[];
  workedOutAt: string | null;
  current: boolean;
};

/** Months in one part of a year. */
const PART = 3;
const partEnd = (from: string, to: string) => {
  const end = addMonths(from, PART - 1);
  return end < to ? end : to;
};

/**
 * The rows of up to 13 months as this person may see them: the database decides what is hidden, and nothing here
 * tells more. `place` null: the whole business. Null while another request holds the months.
 */
export async function loadRows(
  ws: Workspace,
  place: string | null,
  from: string,
  to: string,
  /** False: as the months were last worked out, for a chart of a whole year. A month that never was is still worked out. */
  refresh = true,
): Promise<FinanceRows | null> {
  const supabase = await createClient();
  const p_org = ws.organisation.id;
  const current = !refresh || (await refreshOnce(p_org, [place], monthsBetween(from, to)));
  const readPart = (p_from: string, p_to: string) =>
    fetchAll((first, last) =>
      supabase
        .rpc("fin_profit_and_loss", { p_org, p_location: place, p_from, p_to })
        .order("month")
        .order("location_id")
        .order("line")
        .order("area")
        .order("status")
        .range(first, last),
    );
  // Not worked out before, a year is read in parts, one after another: after a change that reaches every month (new
  // figures from Xero, a matched account) ten properties take longer than one question may, and nothing of it is kept.
  const read = async () => {
    let result = await readPart(from, refresh ? to : partEnd(from, to));
    for (
      let m = addMonths(from, PART);
      !refresh && !result.error && m <= to;
      m = addMonths(m, PART)
    ) {
      const next = await readPart(m, partEnd(m, to));
      result = next.error
        ? next
        : { ...next, data: [...(result.data ?? []), ...(next.data ?? [])] };
    }
    return result;
  };
  const gaps = () => loadUnentered(ws, place, from, to);
  // Without a refresh, reading the figures is what works out a month that never was. What is missing from it is
  // known only after that, so it is read second.
  const [result, unentered] = refresh
    ? await Promise.all([read(), gaps()])
    : await read().then(async (r) => [r, await gaps()] as const);
  if (result.error?.code === "55P03") return null;
  const all = must("The profit and loss", result);
  const months = new Map<string, PlaceMonth>();
  for (const r of all)
    months.set(`${r.month} ${r.location_id}`, {
      place: r.location_id,
      month: r.month,
      status: r.month_status as PlaceMonth["status"],
      at: r.worked_out_at,
      changed: r.changed_since_lock === true,
      days: r.lock_missing_days ?? 0,
      totals: r.wage_totals as PlaceMonth["totals"],
    });
  const times = [...months.values()].flatMap((m) => (m.status !== "locked" && m.at ? [m.at] : []));
  return {
    rows: [
      ...all.map((r) => ({
        locationId: r.location_id,
        month: r.month,
        area: r.area as FinRow["area"],
        line: r.line as FinRow["line"],
        amountPence: r.amount_pence,
        status: r.status as FinRow["status"],
        source: r.source,
      })),
      ...unenteredRows(unentered),
    ],
    months: [...months.values()],
    workedOutAt: times.sort().at(0) ?? null,
    current,
  };
}

/** Rooms, covers and clocked hours of a month, by property. */
export async function loadCounts(ws: Workspace, location: string | null, month: string) {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_key_counts", {
    p_org: ws.organisation.id,
    p_location: location,
    p_month: month,
  });
  return must("The counts of the month", result);
}

/** What each property sold and paid by day in a month that is not over, up to its last complete day. */
export async function loadSoFar(
  ws: Workspace,
  location: string | null,
  month: string,
): Promise<SoFar> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_so_far", {
    p_org: ws.organisation.id,
    p_location: location,
    p_month: month,
  });
  return soFarSchema.parse(must("The month so far", result));
}

/** The days without takings that closing a month asks about. */
export async function loadMissingDays(ws: Workspace, location: string, month: string) {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_missing_days", {
    p_org: ws.organisation.id,
    p_location: location,
    p_month: month,
  });
  return must("The days without takings", result);
}

/** Bills that count in a month, or in any month up to `last`, newest first: every property the person covers, or one. */
export async function loadBills(
  ws: Workspace,
  location: string | null,
  month: string,
  last = month,
) {
  const supabase = await createClient();
  const result = await fetchAll<Bill>((from, to) =>
    supabase
      .rpc("fin_bills", {
        p_org: ws.organisation.id,
        p_location: location,
        p_from: month,
        p_to: last,
      })
      .order("bill_date", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return must("The bills", result);
}

/** Every bill with something left to pay, whatever its months: the first due first. Nothing while payments are not recorded. */
export const loadOwed = cache(async (ws: Workspace, location: string | null) =>
  loadToPay(ws, location, null, null, "owed"),
);
/** Bills whose last day to pay is one of these days, without those already paid. */
export const loadDue = (ws: Workspace, location: string | null, from: string, to: string) =>
  loadToPay(ws, location, from, to, "due");

async function loadToPay(
  ws: Workspace,
  p_location: string | null,
  p_from: string | null,
  p_to: string | null,
  p_list: "owed" | "due",
) {
  const supabase = await createClient();
  const result = await fetchAll<Bill>((from, to) =>
    supabase
      .rpc("fin_bills", { p_org: ws.organisation.id, p_location, p_from, p_to, p_list })
      .order("due_date", { nullsFirst: false })
      .order("id")
      .range(from, to),
  );
  return must("The bills to pay", result);
}

export type Payment = Database["public"]["Functions"]["fin_bill_payments"]["Returns"][number];
/** The payments of a bill, or where a credit note was used, also those undone: the newest first. */
export async function loadPayments(ws: Workspace, bill: string): Promise<Payment[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_bill_payments", {
    p_org: ws.organisation.id,
    p_bill: bill,
  });
  return must("The payments", result);
}

export async function loadRegularCosts(ws: Workspace, location: string | null) {
  const supabase = await createClient();
  const result = await fetchAll<RegularCost>((from, to) =>
    supabase
      .rpc("fin_regular_costs", { p_org: ws.organisation.id, p_location: location })
      .order("name")
      .order("from_month", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return must("The monthly costs", result);
}

export type Import = Database["public"]["Functions"]["fin_imports"]["Returns"][number];
export type ImportedAccount =
  Database["public"]["Functions"]["fin_import_accounts"]["Returns"][number];

/** The accounts uploaded for one property, or for the business itself (null): newest month first. */
export async function loadImports(ws: Workspace, location: string | null) {
  const supabase = await createClient();
  const result = await fetchAll<Import>((from, to) =>
    supabase
      .rpc("fin_imports", { p_org: ws.organisation.id, p_location: location })
      .order("month", { ascending: false })
      .order("imported_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return must("The accounts", result);
}

export async function loadImportAccounts(ws: Workspace, id: string) {
  const supabase = await createClient();
  const result = await fetchAll<ImportedAccount>((from, to) =>
    supabase
      .rpc("fin_import_accounts", { p_org: ws.organisation.id, p_import: id })
      .order("name")
      .order("account_key")
      .range(from, to),
  );
  return must("The accounts", result);
}

/** Where this month comes from the accounts: property ids, and null for the business itself. */
export async function loadAccountsPlaces(ws: Workspace, month: string): Promise<(string | null)[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_accounts_places", {
    p_org: ws.organisation.id,
    p_month: month,
  });
  return must("The accounts", result).map((x) => x.location_id);
}

/** The stamp that a change to the matches is compared with. Only for someone who can match. */
export async function loadMatchesSeen(ws: Workspace, location: string | null): Promise<string> {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_import", {
    p_org: ws.organisation.id,
    p_location: location,
    p_file_name: "",
    p_accounts: [],
    p_check: true,
  });
  return (must("The matches", result) as { seen: string }).seen;
}

/** Sales typed for one property: at most five a month. */
export async function loadSales(ws: Workspace, location: string, from: string, to: string) {
  const supabase = await createClient();
  const result = await supabase.rpc("fin_sales", {
    p_org: ws.organisation.id,
    p_location: location,
    p_from: from,
    p_to: to,
  });
  return must("The sales", result);
}
