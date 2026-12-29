/** How long HR records are kept: the choices in months, and their words. Pure. */
export type KeepRule = {
  kind: string;
  months: number;
  starts_as: number;
  least: number;
  most: number;
  /** The least follows a law or an official guide. */
  by_law: boolean;
};

/**
 * The records that exist so far. A later stage adds its own kind here when its records are built,
 * so nobody is asked about something they can't find: applicants, tips, pay_runs.
 */
export const KEEP_BUILT = [
  "right_to_work",
  "contracts",
  "accidents",
  "cases",
  "surveys",
  "questions",
] as const;
export type KeepKind = (typeof KEEP_BUILT)[number];

const STEPS = [1, 2, 3, 6, 7, 9, 12, 18, 24, 36, 48, 60, 72, 84, 96, 108, 120];

/** What can be chosen: round times within the limits, and always the time in force now. */
export function keepChoices({ months, least, most }: Pick<KeepRule, "months" | "least" | "most">) {
  return [...new Set([...STEPS, least, most, months])]
    .filter((m) => m >= least && m <= most)
    .sort((a, b) => a - b);
}

/** 24 → { years: 2 }, 18 → { months: 18 }. */
export const keepWords = (months: number) =>
  months % 12 === 0
    ? { unit: "years" as const, n: months / 12 }
    : { unit: "months" as const, n: months };
