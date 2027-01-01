import "server-only";
import { partFailed } from "@/lib/log";
import { cache } from "react";
import { can, type Workspace } from "@/core/tenancy";
import { createClient } from "@/lib/supabase/server";
import type { CloseSetup } from "./close";
import type { CloseLeft, DayRecord, MonthOfDays, UnsignedDays } from "./day-close";
import { isDay } from "./schemas";
import type { MyTills } from "./till-count";

export async function loadCloseSetup(ws: Workspace, location: string): Promise<CloseSetup> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_close_setup", {
    p_org: ws.organisation.id,
    p_location: location,
  });
  if (error) throw new Error(`The daily close set-up did not load (${error.code})`);
  return data as unknown as CloseSetup;
}

/** The tills this person may count, for one day; an address with anything but a day is today. */
export async function loadMyTills(ws: Workspace, day: unknown): Promise<MyTills> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_my_tills", {
    p_org: ws.organisation.id,
    p_day: typeof day === "string" && isDay(day) ? day : null,
  });
  if (error) throw new Error(`The tills did not load (${error.code})`);
  return data as unknown as MyTills;
}

/** One day of a property. Null: another property's, or none; the database answers the same to both. */
export async function loadDay(
  ws: Workspace,
  location: string,
  day: string,
): Promise<DayRecord | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_day", {
    p_org: ws.organisation.id,
    p_location: location,
    p_day: day,
  });
  if (error?.code === "42501") return null;
  if (error) throw new Error(`The day did not load (${error.code})`);
  return data as unknown as DayRecord;
}

export async function loadMonthOfDays(
  ws: Workspace,
  location: string,
  month: string,
): Promise<MonthOfDays | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_close_month", {
    p_org: ws.organisation.id,
    p_location: location,
    p_month: month,
  });
  if (error?.code === "42501") return null;
  if (error) throw new Error(`The month of days did not load (${error.code})`);
  return data as unknown as MonthOfDays;
}

/** What the daily close still needs, for To do and Close the month. Null: it did not load. */
export const loadCloseLeft = cache(async (ws: Workspace, month: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("fin_close_left", {
    p_org: ws.organisation.id,
    p_month: month,
  });
  if (error) {
    partFailed("daily close", error);
    return null;
  }
  return data as unknown as CloseLeft[];
});

/**
 * Days of earlier months that nobody signed, for people who may sign: `except` is the month that the screen lists already.
 * Null: it did not load. Once for a page.
 */
export const loadUnsigned = cache(
  async (ws: Workspace, location: string | null, except: string) => {
    if (!can(ws, "finance.close_day")) return [];
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("fin_unsigned_days", {
      p_org: ws.organisation.id,
      p_location: location,
      p_except: except,
    });
    if (error) {
      partFailed("unsigned days", error);
      return null;
    }
    return data as unknown as UnsignedDays[];
  },
);
