import type { PmsDailyFigures } from "@/modules/pms/queries";
import type { Loaded, ShiftsToday } from "./data";
import { coversByDay, pmsToday, shiftCounts } from "./shape";

/**
 * Today's four headline figures for the Overview KPI row (`key-figures.tsx`): Arrivals,
 * Departures, Covers and On Shift. Pure: it shapes what `data.ts` already
 * loaded, so it adds no query.
 *
 * Missing figures are never invented (StatTile's states): `missing` names why, and `value` is
 * then null. A real 0 stays 0.
 * - Arrivals and Departures: today's hotel figures when the PMS gate is open and figures exist;
 *   otherwise "Not connected", with a Set up link only when the PMS gate is open and the person
 *   manages the PMS (the integrations page needs the module on). A failed
 *   read is "Unavailable".
 * - Covers: today's forecast covers (rota forecasts), or "No data".
 * - On Shift: on now / rostered today, from the shift loader, or "No data".
 * `href` is the tile's page, only when its gate is open.
 */
export type QuickFigureKey = "arrivals" | "departures" | "covers" | "onShift";
export type Missing = "notConnected" | "unavailable" | "noData";

export type QuickFigure = {
  key: QuickFigureKey;
  value: number | { now: number; rostered: number } | null;
  missing: Missing | null;
  href: string | null;
  /** Where to connect the source; only for a missing PMS figure and people with pms.manage. */
  setUpHref: string | null;
};

type Forecast = { day: string; covers: number | null };

export function quickFigures(input: {
  pms: Loaded<PmsDailyFigures[]>;
  forecasts: Loaded<Forecast[]>;
  shifts: Loaded<ShiftsToday>;
  today: string;
  scopeMode: "one" | "all";
  base: string;
  canManagePms: boolean;
}): QuickFigure[] {
  const { pms, forecasts, shifts, today, scopeMode, base, canManagePms } = input;

  const hotel = pms.data ? pmsToday(pms.data, today, scopeMode) : null;
  const pmsMissing: Missing | null =
    pms.error === "failed" ? "unavailable" : hotel ? null : "notConnected";
  const pmsTile = (key: "arrivals" | "departures"): QuickFigure => ({
    key,
    value: hotel ? hotel[key] : null,
    missing: pmsMissing,
    href: pms.error === "hidden" ? null : `${base}/today`,
    // Only with the PMS gate open: settings/integrations needs the module on (requireModule),
    // so with the module off the link would lead nowhere.
    setUpHref:
      pmsMissing === "notConnected" && pms.error !== "hidden" && canManagePms
        ? `${base}/settings/integrations`
        : null,
  });

  const covers = forecasts.data ? coversByDay(forecasts.data, [today])[0].covers : null;
  const counts = shifts.data
    ? shiftCounts(shifts.data.shifts, shifts.data.entries, shifts.data.now, shifts.data.timeOn, {
        onLeave: shifts.data.onLeave,
        openBreaks: shifts.data.openBreaks,
      })
    : null;

  return [
    pmsTile("arrivals"),
    pmsTile("departures"),
    {
      key: "covers",
      value: covers,
      missing: forecasts.error === "failed" ? "unavailable" : covers === null ? "noData" : null,
      href: forecasts.error === "hidden" ? null : `${base}/rota/week-plan`,
      setUpHref: null,
    },
    {
      key: "onShift",
      value: counts ? { now: counts.onShiftNow, rostered: counts.onRotaToday } : null,
      missing: shifts.error === "failed" ? "unavailable" : counts ? null : "noData",
      href: shifts.error === "hidden" ? null : `${base}/rota?view=day`,
      setUpHref: null,
    },
  ];
}
