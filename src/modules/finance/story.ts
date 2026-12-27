import type { Headline } from "./components/dash/headline";
import { againstWords, cellPounds, changesOf, pounds, VERDICT_TONE } from "./dash-words";
import { foodMargin } from "./key-figures";
import type { Picture } from "./month-picture";
import { formatMonth } from "./months";
import { againstOf, groupOf, type OverviewKey } from "./overview";
import { formatShare, stockWords, withoutWords, type Say } from "./pl-words";
import { findRow, isPartial, type PlView } from "./profit-loss";

/** The top of the first screens in words. Pure, so what a screen says can be tested without one. `t` is the "finance" namespace. */

/** The larger differences that are said in the sentence under the answer. */
const DRIVERS = 2;

export type Story = { answer: string; why?: string; figures: Headline[] };

const lines = (t: Say, keys: string[]) => keys.map((k) => t(`lines.${k}`)).join(", ");

export function storyOf(
  t: Say,
  o: { picture: Picture; month: string; links: { profit?: string; key?: string } },
): Story {
  const { now, soFar, plan, kind } = o.picture;
  const month = formatMonth(o.month);
  const ebitda = groupOf(now, "ebitda");
  const beside = (key: OverviewKey) => {
    if (!plan) return undefined;
    const { pence, verdict } = againstOf(key, groupOf(now, key), groupOf(plan, key));
    if (pence === null || verdict === null) return undefined;
    const words = againstWords(t, key, pence);
    // Less than £1 is on budget, in words and in colour.
    return {
      words,
      tone: Math.abs(pence) < 50 ? ("quiet" as const) : VERDICT_TONE[verdict],
    };
  };

  /** Without the pay, no profit can be shown: the screen leads with what this person can see and change. */
  const shut = ebitda.word === "hidden";
  const drivers = (not?: OverviewKey) =>
    (plan && kind !== "so_far" ? changesOf(now, plan) : [])
      .filter((c) => c.key !== not && c.pence !== null && Math.abs(c.pence) >= 50)
      .sort((a, b) => Math.abs(b.pence!) - Math.abs(a.pence!))
      .slice(0, DRIVERS)
      .map((c) => t(`dash.is.${c.key}`, { words: againstWords(t, c.key, c.against.pence!) }));
  const salesAnswer = () => {
    if (!plan) return t("dash.answer.none", { month });
    const off = beside("sales");
    return off
      ? t("dash.answer.sales", { month, words: off.words })
      : t("dash.answer.salesUnknown", { month });
  };

  const say = (): Pick<Story, "answer" | "why"> => {
    if (shut)
      return { answer: salesAnswer(), why: [...drivers("sales"), t("dash.shut")].join(" ") };
    if (!plan || kind === "so_far") return { answer: t("dash.answer.none", { month }) };
    const { pence } = againstOf("ebitda", ebitda, groupOf(plan, "ebitda"));
    if (pence === null) {
      const gaps = [...ebitda.missing, ...ebitda.unentered, ...ebitda.unknown];
      return groupOf(plan, "ebitda").word === "hidden"
        ? { answer: t("dash.answer.budgetHidden", { month }) }
        : {
            answer: t("dash.answer.unknown", { month }),
            why: gaps.length ? t("dash.missing", { lines: lines(t, gaps) }) : undefined,
          };
    }
    const how = Math.abs(pence) < 50 ? "same" : pence > 0 ? "above" : "below";
    return {
      answer: t(`dash.answer.${kind === "expected" ? "expected" : "ended"}.${how}`, {
        month,
        amount: pounds(Math.abs(pence)),
      }),
      why:
        [...drivers(), kind === "expected" && t("dash.rest")].filter(Boolean).join(" ") ||
        undefined,
    };
  };

  // Wages by the clock run with the days. Typed ones are the whole month beside part of its sales, so then the expected share is shown.
  const byDay = kind !== "expected" || wagesByDay(soFar);
  const wages = groupOf(byDay ? soFar : now, "wages");
  const wagesPlan = plan && groupOf(plan, "wages");
  const food = foodMargin(soFar, plan);
  const points =
    food.now.value !== null && food.plan?.value != null && !isPartial(food)
      ? food.now.value - food.plan.value
      : null;
  const gop = findRow(now, "gop")!.cell;
  const gopPlan = plan && findRow(plan, "gop")!.cell;
  const gopOff =
    gop.pence !== null && gopPlan?.pence != null && !isPartial(gop)
      ? gop.pence - gopPlan.pence
      : null;
  const note = (c: Parameters<typeof withoutWords>[1]) => withoutWords(t, c).join(" ") || undefined;
  const cost = (key: "stock" | "shared"): Headline => ({
    key,
    label: t(`dash.groups.${key}`),
    value: cellPounds(t, groupOf(soFar, key)),
    against: beside(key),
    href: o.links.profit,
  });
  const all: Headline[] = [
    {
      key: "ebitda",
      label: t(`dash.figure.ebitda.${kind}`),
      value: cellPounds(t, ebitda),
      beside:
        ebitda.margin === "known"
          ? t("overview.ofSales", { share: formatShare(ebitda.marginBp!) })
          : undefined,
      against: beside("ebitda"),
      note: note(ebitda),
      href: o.links.profit,
    },
    {
      key: "sales",
      label: t(`dash.figure.sales.${kind === "actual" ? "actual" : "so_far"}`),
      value: cellPounds(t, groupOf(soFar, "sales")),
      against: beside("sales"),
      href: o.links.profit,
    },
    {
      key: "wages",
      label: t("overview.tiles.wages"),
      value:
        wages.margin === "known"
          ? formatShare(wages.marginBp!)
          : t(wages.word === "hidden" ? "pl.words.hidden" : `pl.marginWords.${wages.margin}`),
      against: beside("wages"),
      note:
        note(wages) ??
        (wagesPlan?.margin === "known"
          ? t("overview.budget", { amount: formatShare(wagesPlan.marginBp!) })
          : undefined),
      href: o.links.profit,
    },
    !sellsFood(soFar) && !(plan && sellsFood(plan))
      ? {
          key: "gop",
          label: t(`dash.figure.gop.${kind}`),
          value: cellPounds(t, gop),
          against:
            gopOff === null
              ? undefined
              : {
                  words: againstWords(t, "ebitda", gopOff),
                  tone: Math.abs(gopOff) < 50 ? "quiet" : gopOff > 0 ? "good" : "bad",
                },
          href: o.links.profit,
        }
      : {
          key: "food",
          label: t("overview.tiles.food"),
          value: food.now.value === null ? t("pl.words.incomplete") : formatShare(food.now.value),
          against:
            points === null
              ? undefined
              : {
                  words: t(
                    `dash.points.${points === 0 ? "same" : points > 0 ? "above" : "below"}`,
                    { points: (Math.abs(points) / 100).toFixed(1) },
                  ),
                  tone: points === 0 ? "quiet" : points > 0 ? "good" : "bad",
                },
          note: isPartial(food)
            ? [...withoutWords(t, food), ...(food.unknown.length ? stockWords(t, food) : [])].join(
                " ",
              )
            : [
                ...stockWords(t, food),
                ...(food.plan?.value != null
                  ? [t("overview.budget", { amount: formatShare(food.plan.value) })]
                  : []),
              ].join(" ") || undefined,
          href: o.links.key,
        },
  ];
  return {
    ...say(),
    figures: shut
      ? [...all.filter((f) => f.key === "sales" || f.key === "food"), cost("stock"), cost("shared")]
      : all,
  };
}

const sellsFood = (v: PlView) =>
  v.parts.some(
    (r) => r.key === "food_drink" && r.terms!.some((x) => x.key === "sales" && x.cell.pence !== 0),
  );
/** Every wage is by the clock, for the whole place or for one part of it. One that was typed is the pay of the whole month. */
export const wagesByDay = (v: PlView, part?: string) =>
  v.kept
    .filter((r) => r.line === "wages" && (part === undefined || r.area === part))
    .every((r) => r.status === "estimate");
