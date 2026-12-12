import { formatClock, isoToLondonLocal } from "@/core/time";

/** Expected guests for one day, per meal. `null` means No data (never an invented number). */
export type MealGuests = { breakfast: number | null; lunch: number | null; dinner: number | null };

type ForecastMeals = {
  breakfast_covers: number | null;
  lunch_covers: number | null;
  dinner_covers: number | null;
};

/**
 * Guests per meal for a day. Breakfast is the hotel's in-house guests of the night before when
 * the hotel system has a figure, then the manager's entry. Lunch and dinner only ever come from
 * the manager's forecast.
 */
export function mealGuests(
  inhouseNightBefore: number | null | undefined,
  forecast: ForecastMeals | null | undefined,
): MealGuests {
  const pick = (v: number | null | undefined) => (v === null || v === undefined ? null : v);
  return {
    breakfast: pick(inhouseNightBefore) ?? pick(forecast?.breakfast_covers),
    lunch: pick(forecast?.lunch_covers),
    dinner: pick(forecast?.dinner_covers),
  };
}

export type RotaEventLine = { name: string; guests: number; time: string };

type EventRow = {
  title: string;
  status: string;
  starts_at: string;
  guests: number;
  final_guests: number | null;
};

/** Confirmed (or completed) events by London day within `days`, earliest first. */
export function eventsByDay(events: EventRow[], days: string[]): Record<string, RotaEventLine[]> {
  const inWeek = new Set(days);
  const out: Record<string, (RotaEventLine & { at: string })[]> = {};
  for (const e of events) {
    if (e.status !== "confirmed" && e.status !== "completed") continue;
    const day = isoToLondonLocal(e.starts_at).slice(0, 10);
    if (!inWeek.has(day)) continue;
    (out[day] ??= []).push({
      name: e.title,
      guests: e.final_guests ?? e.guests,
      time: formatClock(e.starts_at),
      at: e.starts_at,
    });
  }
  return Object.fromEntries(
    Object.entries(out).map(([d, list]) => [
      d,
      list
        .sort((a, b) => a.at.localeCompare(b.at))
        .map(({ name, guests, time }) => ({ name, guests, time })),
    ]),
  );
}

/** The week's dinners: the sum of the days with a known figure, or null when none is known. */
export function weekDinners(days: MealGuests[]): number | null {
  const known = days.map((d) => d.dinner).filter((n): n is number => n !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}
