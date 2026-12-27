import { formatPence } from "@/core/money";
import type { Section } from "@/lib/report-file/model";
import { isStockLine } from "./gross-profit";
import type { KeyGroup, KeyRow, Unit, Value, Why } from "./key-figures";
import { formatShare, stockWords, withoutWords, type Say } from "./pl-words";

/** The words of the key figures, the same on the screen and in a download. `t` is the "finance" namespace. Pure. */
export type NameOf = (place: string) => string;
export type KeyBox = { group: KeyGroup; rows: KeyRow[] };

const COUNT = new Intl.NumberFormat("en-GB");
export const unitWords = (unit: Unit, value: number) =>
  unit === "pence" ? formatPence(value) : unit === "bp" ? formatShare(value) : COUNT.format(value);

/** Whole reasons, each a sentence. */
export function whyWords(t: Say, why: Why, nameOf: NameOf): string {
  if (why.key === "missing" && !why.lines?.length) return t("key.why.missingAny");
  if (why.key === "held" && !why.lines?.length) return t("key.why.heldAny");
  return t(`key.why.${why.key}`, {
    lines: (why.lines ?? [])
      .map((l) => t(`${why.key === "not_known" && isStockLine(l) ? "used" : "lines"}.${l}`))
      .join(", "),
    places: (why.places ?? []).map(nameOf).join(", "),
    days: why.days ?? 0,
  });
}

/** What to know beside a figure that is shown: whether stock was counted, costs that are not in it, and a property without rooms that is. */
export const besideWords = (t: Say, r: KeyRow, nameOf: NameOf): string[] =>
  r.now.value === null
    ? []
    : [
        ...stockWords(t, r),
        ...withoutWords(t, r),
        ...(r.noRooms.length
          ? [
              t("key.noRooms", {
                count: r.noRooms.length,
                places: r.noRooms.map(nameOf).join(", "),
              }),
            ]
          : []),
      ];

/** One word for the budget: its own reasons are on the page of the budget. */
export const planWord = (t: Say, unit: Unit, plan: Value) =>
  plan.value !== null
    ? unitWords(unit, plan.value)
    : t(
        `key.plan.${
          plan.why.key === "hidden" || plan.why.key === "not_set" || plan.why.key === "not_alike"
            ? plan.why.key
            : "unknown"
        }`,
      );

/** The figures that can't be shown, those with the same reason together, in the order of the page. */
export function leftOut(
  t: Say,
  rows: KeyRow[],
  nameOf: NameOf,
): { why: string; names: string[] }[] {
  const list = new Map<string, string[]>();
  for (const r of rows) {
    if (r.now.value !== null) continue;
    const why = whyWords(t, r.now.why, nameOf);
    list.set(why, [...(list.get(why) ?? []), t(`key.names.${r.key}`)]);
  }
  return [...list].map(([why, names]) => ({ why, names }));
}

export const boxTitle = (t: Say, group: KeyGroup, place: string | null) =>
  t(
    group === "business"
      ? place
        ? "key.groups.property"
        : "key.groups.business"
      : `key.groups.${group}`,
  );

const hasPlan = (boxes: KeyBox[]) => boxes.some((b) => b.rows.some((r) => r.plan));

/** A table for each box. One column holds pounds, shares and numbers, so they are words with their unit. */
export function keySections(
  t: Say,
  boxes: KeyBox[],
  place: string | null,
  nameOf: NameOf,
): Section[] {
  const plan = hasPlan(boxes);
  return boxes.map((b) => ({
    heading: boxTitle(t, b.group, place),
    columns: [
      { label: t("key.figure"), width: 2 },
      { label: t("key.actual") },
      ...(plan ? [{ label: t("pl.budget.column") }] : []),
      { label: t("key.how"), width: 2.5 },
      { label: t("pl.file.note"), width: 2.5 },
    ],
    rows: b.rows.map((r) => [
      t(`key.names.${r.key}`),
      r.now.value === null
        ? t(r.now.why.key === "hidden" ? "pl.words.hidden" : "key.left")
        : unitWords(r.unit, r.now.value),
      ...(plan ? [r.plan ? planWord(t, r.unit, r.plan) : ""] : []),
      t(`key.formula.${r.key}`),
      r.now.value === null ? whyWords(t, r.now.why, nameOf) : besideWords(t, r, nameOf).join(" "),
    ]),
  }));
}

/** Which budget stands beside the figures. */
export const budgetWords = (t: Say, budgets: { name: string; version: number }[]) =>
  t("key.budgetFrom", { names: budgets.map((b) => t("budgets.compare.name", b)).join("; ") });
