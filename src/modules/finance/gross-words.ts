import { formatDate } from "@/core/time";
import { addDays } from "@/core/time";
import type { Section } from "@/lib/report-file/model";
import type { Headline } from "./components/dash/headline";
import { pounds } from "./dash-words";
import { exact } from "./day-words";
import {
  NO_COST,
  type Column,
  type Gap,
  type GrossProfit,
  type StockLineKey,
} from "./gross-profit";
import { addMonths, formatMonth } from "./months";
import { formatShare, type Say } from "./pl-words";

/** The words of the gross profit, the same on the screen and in a download. `t` is the "finance" namespace. Pure. */
export type GrossCell = { value: string; quiet?: boolean };
export type GrossTableRow = {
  key: string;
  name: string;
  strong: boolean | "soft";
  note?: string;
  cells: GrossCell[];
};

const isEstimate = (c: Pick<Column, "label">) => c.label === "estimate";
/** "Counted", "Estimate" or "From accounts". */
export const labelWord = (t: Say, label: GrossProfit["label"]) =>
  label ? t(`gross.label.${label}`) : undefined;
export const usedName = (t: Say, g: Pick<GrossProfit, "label">) =>
  t(isEstimate(g) ? "gross.rows.usedEstimate" : "gross.rows.used");

export const columnNames = (t: Say, g: GrossProfit) =>
  g.columns.map((c) => t(`gross.columns.${c.key}`));

export function grossRows(t: Say, g: GrossProfit): GrossTableRow[] {
  const quiet = (key: string): GrossCell => ({ value: t(`gross.${key}`), quiet: true });
  const none: GrossCell = { value: "" };
  const row = (
    key: string,
    name: string,
    strong: boolean | "soft",
    cell: (c: Column) => GrossCell,
    note?: string,
  ): GrossTableRow => ({
    key,
    name,
    strong,
    ...(note ? { note } : {}),
    cells: g.columns.map(cell),
  });
  const amount = (n: number | null, word: string): GrossCell =>
    n === null ? quiet(word) : { value: exact(n) };
  const minus = (n: number | null, word: string): GrossCell =>
    n === null ? quiet(word) : { value: exact(-n || 0) };
  /** Other goods are sold with the food and drink, so their sales have no column of their own. */
  const ofSales = (c: Column, cell: () => GrossCell) => (c.key === "other" ? none : cell());
  const some = (key: "added" | "returned" | "moved") => g.columns.some((c) => c[key]);
  /** The start and the end together are only of what was counted: said where something wasn't. */
  const partly = (key: "start" | "end") =>
    g.label === "estimate" && g.why !== "added" && g.columns.some((c) => c[key] !== null)
      ? t("gross.partlyCounted")
      : undefined;
  return [
    row("sales", t("gross.rows.sales"), "soft", (c) =>
      ofSales(c, () => amount(c.sales, c.key === "together" ? "notKnown" : "notSplit")),
    ),
    ...(g.workings
      ? [
          row(
            "start",
            t("gross.rows.start"),
            false,
            (c) => amount(c.start, c.unused.start ? "notUsed" : "notCounted"),
            partly("start"),
          ),
          ...(some("added")
            ? [row("added", t("gross.rows.added"), false, (c) => amount(c.added, "notKnown"))]
            : []),
          row(
            "bought",
            t("gross.rows.bought"),
            false,
            (c) => amount(c.bought, "notKnown"),
            g.lateBills ? t("gross.lateBills", { amount: exact(g.lateBills) }) : undefined,
          ),
          ...(some("returned")
            ? [
                row("returned", t("gross.rows.returned"), false, (c) =>
                  minus(c.returned, "notKnown"),
                ),
              ]
            : []),
          ...(some("moved")
            ? [row("moved", t("gross.rows.moved"), false, (c) => amount(c.moved, "notKnown"))]
            : []),
          row(
            "end",
            t("gross.rows.end"),
            false,
            (c) => minus(c.end, c.unused.end ? "notUsed" : "notCounted"),
            partly("end"),
          ),
        ]
      : []),
    row("used", usedName(t, g), "soft", (c) => amount(c.used, "notKnown")),
    row("profit", t("gross.rows.profit"), true, (c) =>
      ofSales(c, () => amount(c.profit, "notKnown")),
    ),
    row("margin", t("gross.rows.margin"), true, (c) =>
      ofSales(c, () =>
        c.margin !== null
          ? { value: formatShare(c.margin) }
          : quiet(c.sales === 0 ? "noSales" : "notKnown"),
      ),
    ),
  ];
}

/** The figures at the top. Without the split of sales there is no margin of food or of drink. */
export function figuresOf(
  t: Say,
  g: GrossProfit,
  /** The budget's share; null: no budget, or it can't be compared. */
  plan: { value: number | null } | null,
): Headline[] {
  const at = (key: Column["key"]) => g.columns.find((c) => c.key === key);
  const all = at("together")!;
  const label = labelWord(t, g.label);
  const margin = (key: "food" | "drink"): Headline => {
    const c = at(key)!;
    return {
      key,
      label: t(`gross.figures.${key}`),
      value: c.margin === null ? t("gross.notKnown") : formatShare(c.margin),
      note:
        c.used === null
          ? undefined
          : t(
              `gross.figures.${!isEstimate(c) ? "used" : c.why === "added" ? "usedEstimate" : "bought"}.${key}`,
              {
                amount: pounds(c.used),
              },
            ),
    };
  };
  const split = at("food")?.margin != null || at("drink")?.margin != null;
  const change = g.atStart === null || g.atEnd === null ? null : g.atEnd - g.atStart;
  return [
    {
      key: "profit",
      label: t("gross.figures.profit"),
      value: all.profit === null ? t("gross.notKnown") : pounds(all.profit),
      note:
        [
          all.profit !== null && label && `${label}.`,
          all.margin !== null &&
            `${t("overview.ofSales", { share: formatShare(all.margin) })}${plan?.value != null ? "." : ""}`,
          plan?.value != null && t("overview.budget", { amount: formatShare(plan.value) }),
        ]
          .filter(Boolean)
          .join(" ") || undefined,
    },
    ...(split
      ? [margin("food"), margin("drink")]
      : [
          {
            key: "used",
            label: usedName(t, g),
            value: all.used === null ? t("gross.notKnown") : pounds(all.used),
          },
        ]),
    {
      key: "stock",
      label: t("gross.figures.atEnd"),
      value: g.atEnd === null ? t("gross.notCounted") : pounds(g.atEnd),
      note:
        change === null
          ? undefined
          : Math.abs(change) < 50
            ? t("gross.figures.same")
            : t(`gross.figures.${change < 0 ? "less" : "more"}`, {
                amount: pounds(Math.abs(change)),
              }),
    },
  ];
}

export type GrossAbout = {
  nameOf: (place: string) => string;
  /** More than one property is on show, so each reason names its own. */
  several: boolean;
  /** The month before; null: it is not known. */
  before: GrossProfit | null;
};
export type Trust = { key: string; title: string; meta: string; word: string; good: boolean };

const list = (t: Say, names: string[]) =>
  names.length > 1
    ? t("gross.and", { first: names.slice(0, -1).join(", "), last: names.at(-1)! })
    : names[0];
const goods = (t: Say, lines: StockLineKey[]) => {
  const names = lines.map((l) => t(`gross.goods.${l}`));
  const said = list(t, names);
  return said.charAt(0).toUpperCase() + said.slice(1);
};
/** The day that a count was for: the last of the month before, or of this one. */
const dayOf = (month: string, at: Gap["at"]) =>
  formatDate(addDays(at === "start" ? month : addMonths(month, 1), -1));
const whyOf = (t: Say, month: string, gap: Gap) =>
  t(`gross.states.${gap.state}`, { day: dayOf(month, gap.at) });

/** What the figure rests on, each with one word. */
export function trustOf(t: Say, g: GrossProfit, o: GrossAbout): Trust[] {
  const word = (key: string) => t(`gross.${key}`);
  const at = (place: string | null, what: string) =>
    o.several && place ? t("dash.needs.at", { place: o.nameOf(place), what }) : what;
  const estimate = { word: word("label.estimate"), good: false };
  const rows: Trust[] = [];
  if (g.label === "accounts")
    rows.push({
      key: "accounts",
      title: word("trust.accounts"),
      meta: word("trust.accountsMeta"),
      word: word("label.accounts"),
      good: true,
    });
  else if (g.label && !g.workings)
    rows.push({
      key: "kept",
      title: word("trust.kept"),
      meta: word("trust.keptMeta"),
      word: labelWord(t, g.label)!,
      good: g.label === "counted",
    });
  else if (g.label === "counted")
    rows.push({
      key: "counted",
      title: word("trust.counted"),
      meta: word(g.typed ? "trust.typed" : g.alone ? "trust.alone" : "trust.signed"),
      word: word("label.counted"),
      good: true,
    });
  for (const gap of g.gaps)
    rows.push({
      key: `${gap.place} ${gap.at} ${gap.state}`,
      title: at(gap.place, t(`gross.trust.${gap.at}`, { goods: goods(t, gap.lines) })),
      meta: whyOf(t, g.month, gap),
      ...estimate,
    });
  for (const b of g.below)
    rows.push({
      key: `below ${b.place} ${b.line}`,
      title: at(b.place, word("trust.below")),
      meta: t("gross.trust.belowMeta", { goods: goods(t, [b.line]) }),
      ...estimate,
    });
  for (const a of g.added)
    rows.push({
      key: `added ${a.place} ${a.line}`,
      title: at(a.place, word("trust.added")),
      meta: t(`gross.trust.${a.inBill ? "addedInBill" : "addedMeta"}`, {
        goods: goods(t, [a.line]),
      }),
      ...estimate,
    });
  if (o.before?.label && o.before.label !== "accounts") {
    const [first] = o.before.gaps;
    const counted = o.before.label === "counted";
    rows.push({
      key: "before",
      title: formatMonth(o.before.month),
      meta: counted
        ? word("trust.counted")
        : first
          ? t("gross.trust.soBought", { why: whyOf(t, o.before.month, first) })
          : word("trust.bought"),
      word: labelWord(t, o.before.label)!,
      good: counted,
    });
  }
  if (g.workings && (g.fromStock || g.costsMissing.length)) {
    const uncosted = g.gaps.some((x) => x.state === "no_cost");
    const none = !g.costsMissing.length && !uncosted;
    rows.push({
      key: "costs",
      title: word("trust.costs"),
      meta: none
        ? word("trust.costsMeta")
        : g.costsMissing.length
          ? NO_COST.flatMap((kind) => {
              const lines = g.costsMissing.filter((c) => c.kinds.includes(kind));
              return lines.length
                ? [
                    t(`gross.trust.noCost.${kind}`, {
                      goods: goods(t, [...new Set(lines.map((c) => c.line))]),
                    }),
                  ]
                : [];
            }).join(". ")
          : word("trust.costsCounted"),
      word: word(none ? "yes" : "no"),
      good: none,
    });
  }
  return rows;
}

export type TrendRow = {
  month: string;
  /** null: it is being worked out. */
  g: GrossProfit | null;
};
/** The margin of the last months: food where the sales are split, otherwise both together. */
export function trendOf(t: Say, months: TrendRow[]) {
  // Food only when it is known wherever both together are: a row of "not known" would say less than the whole.
  const marginOf = (g: GrossProfit | null, key: Column["key"]) =>
    g?.columns.find((c) => c.key === key)?.margin ?? null;
  const some = months.filter((m) => marginOf(m.g, "together") !== null);
  const food = some.length > 0 && some.every((m) => marginOf(m.g, "food") !== null);
  return {
    title: t(food ? "gross.trend.food" : "gross.trend.together"),
    rows: months.map(({ month, g }) => {
      const c = g?.columns.find((x) => x.key === (food ? "food" : "together"));
      const label = c && isEstimate(c) && c.margin !== null;
      return {
        key: month,
        name: label ? t("gross.trend.estimate", { month: formatMonth(month) }) : formatMonth(month),
        value:
          c?.margin != null
            ? formatShare(c.margin)
            : t(c?.sales === 0 || g?.nothing ? "gross.noSales" : "gross.notKnown"),
      };
    }),
  };
}

/** The download: the table, what the figure rests on, and the last months. */
export function grossSections(
  t: Say,
  g: GrossProfit,
  trust: Trust[],
  trend: ReturnType<typeof trendOf>,
): Section[] {
  return [
    {
      heading: t("gross.how"),
      columns: [
        { label: t("gross.name"), width: 2 },
        ...columnNames(t, g).map((label) => ({ label })),
      ],
      rows: grossRows(t, g).map((r) => [
        r.note ? `${r.name} (${r.note})` : r.name,
        ...r.cells.map((c) => c.value),
      ]),
    },
    {
      heading: t("gross.trust.title"),
      columns: [
        { label: t("gross.trust.about"), width: 2 },
        { label: t("pl.file.note"), width: 3 },
        { label: t("gross.trust.word") },
      ],
      rows: trust.map((r) => [r.title, r.meta, r.word]),
    },
    {
      heading: trend.title,
      columns: [{ label: t("gross.trend.month"), width: 2 }, { label: t("gross.rows.margin") }],
      rows: trend.rows.map((r) => [r.name, r.value]),
    },
  ];
}

/** One sentence: whether stock was counted, and when. */
export function answerOf(t: Say, g: GrossProfit, o: { open: boolean }): string {
  const month = formatMonth(g.month);
  if (g.columns.at(-1)!.profit === null) return t("gross.answer.unknown", { month });
  if (g.label === "accounts") return t("gross.answer.accounts");
  if (g.label === "counted")
    return g.dates.start && g.dates.end
      ? t("gross.answer.counted", {
          start: formatDate(g.dates.start),
          end: formatDate(g.dates.end),
        })
      : t("gross.answer.countedSome", { month });
  if (!o.open && g.why === "unknown")
    return t("gross.answer.partly", {
      goods: list(
        t,
        g.unknown.map((l) => t(`gross.goods.${l}`)),
      ),
    });
  if (!o.open && (g.why === "added" || g.why === "cost"))
    return t(`gross.answer.${g.why}`, { month });
  return t(o.open ? "gross.answer.open" : "gross.answer.estimate", { month });
}

/** Deliveries are named up to this many. */
const NAMED = 4;
/** What was written down after the month was closed, so it is in no month. */
export function lateWords(t: Say, late: GrossProfit["late"]): string | null {
  if (!late.length) return null;
  const list = late
    .slice(0, NAMED)
    .map((x) => `${x.name} ${exact(x.pence)}`)
    .join(", ");
  const more = late.length - NAMED;
  return t("gross.trust.lateMeta", {
    list: more > 0 ? t("gross.trust.lateMore", { list, count: more }) : list,
  });
}
