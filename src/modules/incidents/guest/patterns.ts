import { GUEST_AREAS, GUEST_CAUSES, type GuestArea, type GuestCause } from "../constants";

/** One period of guest_feedback_summary(). */
export type GuestPeriod = {
  complaints: number;
  requests: number;
  cost_pence: number;
  happy: number;
  not_happy: number;
  unknown: number;
  by_cause: Partial<Record<GuestCause, number>>;
  by_area: Partial<Record<GuestArea, number>>;
  /** Monday first. */
  by_weekday: number[];
};
export type GuestSummary = { current: GuestPeriod; previous: GuestPeriod };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

function counts<K extends string>(v: unknown, keys: readonly K[]): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  if (v && typeof v === "object") {
    for (const k of keys) {
      const n = num((v as Record<string, unknown>)[k]);
      if (n > 0) out[k] = n;
    }
  }
  return out;
}

function period(v: unknown): GuestPeriod {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const days = Array.isArray(o.by_weekday) ? o.by_weekday : [];
  return {
    complaints: num(o.complaints),
    requests: num(o.requests),
    cost_pence: num(o.cost_pence),
    happy: num(o.happy),
    not_happy: num(o.not_happy),
    unknown: num(o.unknown),
    by_cause: counts(o.by_cause, GUEST_CAUSES),
    by_area: counts(o.by_area, GUEST_AREAS),
    by_weekday: Array.from({ length: 7 }, (_, i) => num(days[i])),
  };
}

/** Reads the database's JSON, filling anything missing with zeros. */
export function parseGuestSummary(json: unknown): GuestSummary {
  const o = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  return { current: period(o.current), previous: period(o.previous) };
}

/** Causes that keep coming up: 3 or more this period and more than the period before. */
export function repeatCauses(
  s: GuestSummary,
): { cause: GuestCause; now: number; before: number }[] {
  return GUEST_CAUSES.map((cause) => ({
    cause,
    now: s.current.by_cause[cause] ?? 0,
    before: s.previous.by_cause[cause] ?? 0,
  }))
    .filter((c) => c.now >= 3 && c.now > c.before)
    .sort((a, b) => b.now - a.now);
}

/** Whole percent of guests who left happy, among those whose outcome is known. */
export function happyShare(p: { happy: number; not_happy: number }): number | null {
  const known = p.happy + p.not_happy;
  return known === 0 ? null : Math.round((p.happy / known) * 100);
}
