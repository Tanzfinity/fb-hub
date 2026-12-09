/**
 * Operational Health (owner approval 09/12/2026; spec
 * `docs/superpowers/specs/2026-12-08-operational-health-score.md`). The per-area counts come
 * from `public.operational_health()`; this file only combines them. Pure, no I/O.
 */

export type HealthAreaKey = "foodSafety" | "cleaning" | "staffing" | "maintenance";

/** One area this week: items due and done, and the score (null below 5 due items). */
export type HealthArea = {
  key: HealthAreaKey;
  due: number;
  done: number;
  score: number | null;
  prevScore: number | null;
};

export type HealthStatus = "onTrack" | "attention" | "atRisk";

/** Board order, and the database's names for each area. */
const ORDER: [HealthAreaKey, string][] = [
  ["foodSafety", "food_safety"],
  ["cleaning", "cleaning"],
  ["staffing", "staffing"],
  ["maintenance", "maintenance"],
];

type Row = {
  area: string;
  due: number;
  done: number;
  score: number | null;
  prev_score: number | null;
};

/** The function's rows as areas, in board order; unknown areas are dropped. */
export function toHealthAreas(rows: Row[]): HealthArea[] {
  return ORDER.flatMap(([key, name]) => {
    const r = rows.find((row) => row.area === name);
    return r
      ? [
          {
            key,
            due: Number(r.due),
            done: Number(r.done),
            score: r.score ?? null,
            prevScore: r.prev_score ?? null,
          },
        ]
      : [];
  });
}

const average = (scores: (number | null)[]): number | null => {
  const s = scores.filter((n): n is number => n !== null);
  return s.length === 0 ? null : Math.round(s.reduce((a, b) => a + b, 0) / s.length);
};

/**
 * The overall score: the plain average of the areas that have a score, rounded to a whole
 * number (no weighting). Last week's is worked out the same way; the change is shown only
 * when both weeks have a score.
 */
export function overallHealth(areas: HealthArea[]): {
  score: number | null;
  previous: number | null;
  change: number | null;
} {
  const score = average(areas.map((a) => a.score));
  const previous = average(areas.map((a) => a.prevScore));
  return { score, previous, change: score !== null && previous !== null ? score - previous : null };
}

/** 90–100 on track, 75–89 needs attention, below 75 at risk. */
export function healthStatus(score: number): HealthStatus {
  if (score >= 90) return "onTrack";
  if (score >= 75) return "attention";
  return "atRisk";
}
