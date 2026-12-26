import { LEFT_OUT, matchOf, suggest, type Match, type MatchLine } from "./match";
import { readAmounts, type Answer, type MonthSum, type ParsedAccounts } from "./parse";

/** What the preview shows and what is then saved: the page and the server work it out with the same functions. */

export type MonthState = "new" | "replaces" | "same" | "locked" | "closed";
/** The answer of public.fin_import() when it only checks. */
export type ImportCheck = {
  seen: string;
  months: { month: string; state: MonthState; imported_at: string | null }[];
  matches: { key: string; line: MatchLine; area: Match["area"] }[];
};
/** null: not matched. */
export type Choices = Record<string, Match | null>;
export type Preview = { file: string; parsed: ParsedAccounts; check: ImportCheck };

/** The matches saved for these accounts. */
export const savedChoices = (check: ImportCheck): Choices =>
  Object.fromEntries(check.matches.map((m) => [m.key, matchOf(m.line, m.area)]));

/** What an account starts with: its saved match, else a suggestion. */
export function startingChoices(p: ParsedAccounts, check: ImportCheck): Choices {
  const saved = savedChoices(check);
  return Object.fromEntries(p.accounts.map((a) => [a.key, saved[a.key] ?? suggest(a)]));
}

/** An account that was matched before is an account: it is not asked again. */
export const startingAnswers = (p: ParsedAccounts, check: ImportCheck): Record<string, Answer> => {
  const saved = savedChoices(check);
  return Object.fromEntries(p.questions.filter((k) => saved[k]).map((k) => [k, "account"]));
};

export const same = (a: Match | null | undefined, b: Match | null | undefined) =>
  (a?.line ?? null) === (b?.line ?? null) && (a?.area ?? null) === (b?.area ?? null);

/** The choices that are not saved yet, as the database takes them. */
export const changedMatches = (now: Choices, saved: Choices) =>
  Object.entries(now)
    .filter(([key, m]) => !same(m, saved[key]))
    .map(([key, m]) => ({ key, line: m?.line ?? null, area: m?.area ?? "shared" }));

export type MonthPreview = MonthSum & {
  state: MonthState;
  importedAt: string | null;
  /** Left out by the person: not in the profit, but in the file's own total. */
  leftOut: number;
};

/** Each month against the file's own total. */
export function monthsOf(p: ParsedAccounts, check: ImportCheck, choices: Choices) {
  const read = readAmounts(p, (key) => choices[key] ?? null);
  const out = p.accounts.map((a) => choices[a.key]?.line === LEFT_OUT);
  return {
    ...read,
    months: read.months.map((m): MonthPreview => {
      const of = check.months.find((x) => x.month === m.month);
      return {
        ...m,
        state: of?.state ?? "new",
        importedAt: of?.imported_at ?? null,
        leftOut: read.rows.reduce((t, r, i) => t + (out[i] ? (r.amounts[m.month] ?? 0) : 0), 0),
      };
    }),
  };
}

/** Months that can be saved. A locked month, and one after the property closed, stay as they are. */
export const canSave = (m: { state: MonthState }) => m.state !== "locked" && m.state !== "closed";

/** The rows as public.fin_import() takes them, for these months only. */
export function rowsToSend(
  read: ReturnType<typeof readAmounts>,
  months: readonly string[],
): {
  key: string;
  code: string;
  name: string;
  assumed: boolean;
  amounts: Record<string, number>;
}[] {
  return read.rows.map(({ key, code, name, assumed, amounts }) => ({
    key,
    code,
    name,
    assumed,
    amounts: Object.fromEntries(Object.entries(amounts).filter(([m]) => months.includes(m))),
  }));
}
