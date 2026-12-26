import { LEFT_OUT, matchOf, suggest, type Match, type MatchLine } from "./match";
import { readAmounts, readEffect, type Answer, type MonthSum, type ParsedAccounts } from "./parse";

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
/** `print` stands for the file's contents, the place and the chosen month. */
export type Preview = { file: string; print: string; parsed: ParsedAccounts; check: ImportCheck };

/** The matches saved for these accounts. */
export const savedChoices = (check: ImportCheck): Choices =>
  Object.fromEntries(check.matches.map((m) => [m.key, matchOf(m.line, m.area)]));

const usable = (m: Match | null, lines: readonly string[]) =>
  m === null || m.line === LEFT_OUT || lines.includes(m.line);

/** What an account starts with: its saved match, else a suggestion among the lines this person can use (accountLines). */
export function startingChoices(
  p: ParsedAccounts,
  check: ImportCheck,
  lines: readonly string[],
): Choices {
  const saved = savedChoices(check);
  return Object.fromEntries(
    p.accounts.map((a) => {
      const guess = suggest(a);
      return [a.key, saved[a.key] ?? (usable(guess, lines) ? guess : null)];
    }),
  );
}

/** The accounts that seem to belong on a line this person cannot use here, with that line. */
export const linesNotMine = (
  p: ParsedAccounts,
  lines: readonly string[],
): Record<string, MatchLine> =>
  Object.fromEntries(
    p.accounts.flatMap((a) => {
      const guess = suggest(a);
      return guess && !usable(guess, lines) ? [[a.key, guess.line]] : [];
    }),
  );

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
  /** Something is left out, also when it makes nothing together. */
  isLeftOut: boolean;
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
        isLeftOut: read.rows.some((r, i) => out[i] && !!r.amounts[m.month]),
        leftOut: read.rows.reduce((t, r, i) => t + (out[i] ? (r.amounts[m.month] ?? 0) : 0), 0),
      };
    }),
  };
}

type Rows = ReturnType<typeof readAmounts>["rows"];

/** The same, month by month: added together, an amount cut at its comma (1 and 200) can't be seen. */
export const monthEffects = (
  rows: Rows,
  choices: Choices,
  months: readonly string[],
): Record<string, { month: string; pence: number }[]> =>
  Object.fromEntries(
    rows.map(({ key, amounts, assumed }) => [
      key,
      months.map((month) => ({
        month,
        pence: readEffect(amounts[month] ?? 0, assumed, choices[key]?.line ?? null),
      })),
    ]),
  );

/** What each account does to the profit, all months together. */
export const effectsOf = (rows: Rows, choices: Choices) =>
  Object.fromEntries(
    rows.map(({ key, amounts, assumed }) => [
      key,
      readEffect(
        Object.values(amounts).reduce((a, b) => a + b, 0),
        assumed,
        choices[key]?.line ?? null,
      ),
    ]),
  );

/** Months that can be saved. A locked month, and one after the property closed, stay as they are. */
export const canSave = (m: { state: MonthState }) => m.state !== "locked" && m.state !== "closed";

/** What the tick "for that month only" confirms: what was checked, and the months the preview named. */
export const confirmation = (print: string, months: readonly string[]) =>
  `${print}:${[...months].sort().join(",")}`;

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
