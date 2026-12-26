import type { Budget } from "./budget";
import { addMonths, formatMonth } from "./months";
import type { Say } from "./pl-words";

/**
 * What starting a budget did, and which months an approved one is used for, as sentences for its page. `t` is the "finance"
 * namespace. Pure.
 */
type Noted = Pick<Budget, "id" | "year_start" | "lines" | "notes" | "used">;

/** "April 2027", or "April 2027 to June 2027". */
const span = (t: Say, months: string[]) =>
  months.length === 1
    ? formatMonth(months[0])
    : t("pl.period", { from: formatMonth(months[0]), to: formatMonth(months.at(-1)!) });

/** Neighbouring months that `same` puts together. */
function runs<T extends { month: string }>(list: T[], same: (a: T, b: T) => boolean): T[][] {
  const out: T[][] = [];
  for (const x of list) {
    const last = out.at(-1)?.at(-1);
    if (last && addMonths(last.month, 1) === x.month && same(last, x)) out.at(-1)!.push(x);
    else out.push([x]);
  }
  return out;
}

export function noteWords(t: Say, b: Noted): string[] {
  const { older = [], rises = [], left_out = [], to_fill = [] } = b.notes ?? {};
  const names = (lines: string[]) => lines.map((l) => t(`lines.${l}`)).join(", ");
  const open = to_fill.filter((l) =>
    b.lines.some((x) => x.line === l && x.area === "shared" && x.status === "missing"),
  );
  return [
    ...(older.length
      ? runs(older, (x, y) => addMonths(x.from, 1) === y.from).map((r) =>
          t("budgets.notes.older", {
            count: r.length,
            months: span(
              t,
              r.map((x) => x.month),
            ),
            from: span(
              t,
              r.map((x) => x.from),
            ),
          }),
        )
      : []),
    ...rises.map((r) =>
      t(`budgets.notes.${r.from <= b.year_start ? "riseAll" : "riseFrom"}`, {
        rise: t(`budgets.notes.rises.${r.rise}`),
        month: formatMonth(r.from),
      }),
    ),
    ...(left_out.length ? [t("budgets.notes.leftOut", { lines: names(left_out) })] : []),
    ...(open.length ? [t("budgets.notes.toFill", { lines: names(open) })] : []),
    ...(b.used?.length
      ? [
          t("budgets.notes.used"),
          ...runs(b.used, (x, y) => x.id === y.id).map((r) => {
            const months = span(
              t,
              r.map((x) => x.month),
            );
            return r[0].id === b.id
              ? t("budgets.notes.usedThis", { months })
              : t("budgets.notes.usedOther", { months, name: r[0].name, version: r[0].version });
          }),
        ]
      : []),
  ];
}

/** Where the budget beside a profit and loss comes from: more than one when the year of the business changed. */
export function planWords(t: Say, budgets: { name: string; version: number }[]): string {
  if (budgets.length === 1) return t("pl.budget.from", budgets[0]);
  const names = budgets.map((b) => t("budgets.compare.name", b));
  return t("pl.budget.fromSeveral", {
    names: names.slice(0, -1).join("; "),
    last: names.at(-1)!,
  });
}
