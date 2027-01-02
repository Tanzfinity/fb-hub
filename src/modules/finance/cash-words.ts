import { formatDate } from "@/core/time";
import {
  canSpend,
  cashWeeks,
  firstBelow,
  lowestWeek,
  missingForAnswer,
  whatIf,
  type CashMove,
  type CashWeek,
  type Change,
} from "./cash-flow";
import type { CashFlow } from "./cash-setup";
import type { Headline } from "./components/dash/headline";
import { pounds, shortPounds } from "./dash-words";
import { exact } from "./day-words";
import { formatMonth } from "./months";
import type { Say } from "./pl-words";
import type { Story } from "./story";

/** What the cash flow page says. Pure. `t` is the "finance" namespace. */

const heldOf = (f: CashFlow) => ({
  deposits: f.deposits,
  vouchers: f.vouchers,
  tips: f.settings.tips_owed_pence ?? 0,
});
export const weeksOf = (f: CashFlow, moves: CashMove[] = f.moves): CashWeek[] =>
  cashWeeks(f.balance?.pence ?? 0, f.today, moves, heldOf(f));

/** Money that can be spent is never rounded up. */
const down = (pence: number) => pounds(Math.floor(pence / 100) * 100);

/** Events or Spa is off while money is held in it: what the amounts held for others leave out, as in Money held. */
export function notHeld(t: Say, f: Pick<CashFlow, "gaps">): string | null {
  const off = missingForAnswer(f.gaps).filter((k) => k === "events_off" || k === "spa_off");
  return off.length
    ? t("held.figures.without", { kind: off.map((k) => t(`cash.needs.${k}`)).join(", ") })
    : null;
}

/** The answer and its figures. Without a balance there is no forecast, so nothing here. */
export function cashStory(t: Say, f: CashFlow, weeks: CashWeek[]): Story {
  const low = lowestWeek(weeks);
  const minimum = f.settings.lowest_pence;
  const spare = canSpend(weeks, minimum);
  const missing = missingForAnswer(f.gaps);
  const names = missing.map((k) => t(`cash.needs.${k}`)).join(", ");
  const day = formatDate(low.lowDay.day);
  const why = low.biggest
    ? t("cash.answer.lowestWhen", { day, part: t(`cash.goes.${low.biggest}`) })
    : t("cash.answer.lowest", { day });
  const below = minimum === null ? null : firstBelow(weeks, minimum);

  const say = (): Pick<Story, "answer" | "why"> => {
    if (missing.length)
      return { answer: t("cash.answer.missing", { names }), why: t("cash.answer.missingWhy") };
    if (spare === null)
      return {
        answer: t("cash.answer.noMinimum", { day, amount: pounds(low.lowDay.pence) }),
        why: t("cash.answer.noMinimumWhy"),
      };
    if (spare < 0)
      return {
        answer: t("cash.answer.below", {
          amount: pounds(Math.ceil(-spare / 100) * 100),
          week: formatDate(below!.start),
        }),
        why,
      };
    if (spare < 100) return { answer: t("cash.answer.nothing"), why };
    return { answer: t("cash.answer.spend", { amount: down(spare) }), why };
  };

  const figures: Headline[] = [
    {
      key: "bank",
      label: t("cash.figures.bank"),
      value: pounds(f.balance!.pence),
      note: t(f.balance_from === "xero" ? "cash.figures.bankXero" : "cash.figures.bankNote", {
        day: formatDate(f.balance!.on_day),
      }),
    },
    {
      key: "lowest",
      label: t("cash.figures.lowest"),
      value: pounds(low.lowDay.pence),
      note: t("cash.figures.lowestNote", { day }),
    },
    {
      key: "guests",
      label: t("cash.figures.guests"),
      value: pounds(low.lowDay.held),
      note:
        notHeld(t, f) ??
        t(f.settings.tips_owed_pence ? "cash.figures.guestsTips" : "cash.figures.guestsNote"),
    },
    missing.length
      ? {
          key: "spend",
          label: t("cash.figures.spend"),
          value: t("cash.figures.unknown"),
          note: t("cash.figures.unknownNote", { names }),
        }
      : spare === null
        ? {
            key: "spend",
            label: t("cash.figures.spend"),
            value: t("cash.figures.unknown"),
            note: t("cash.figures.noMinimum"),
          }
        : {
            key: "spend",
            label: t("cash.figures.spend"),
            value: down(Math.max(0, spare)),
            ...(spare < 0
              ? { against: { words: t("cash.figures.belowMinimum"), tone: "bad" as const } }
              : {
                  note: t("cash.figures.spendNote", {
                    lowest: pounds(low.lowDay.pence),
                    held: pounds(low.lowDay.held),
                    minimum: pounds(minimum!),
                  }),
                }),
          },
  ];
  return { ...say(), figures };
}

/** "£34k known, £7k estimated". */
export const sureWords = (t: Say, w: Pick<CashWeek, "known" | "estimated">) =>
  !w.known && !w.estimated
    ? t("cash.sure.nothing")
    : [
        w.known && t("cash.sure.known", { amount: shortPounds(w.known) }),
        w.estimated && t("cash.sure.estimated", { amount: shortPounds(w.estimated) }),
      ]
        .filter(Boolean)
        .join(", ");

export function moveName(t: Say, m: CashMove): string {
  switch (m.source_kind) {
    case "sales":
    case "budget":
      return t(`lines.${m.what}`);
    case "delivery":
      // The supplier's name, or the kind of stock where nobody chose one.
      return m.what?.startsWith("stock_") || m.what === "cleaning"
        ? t(`lines.${m.what}`)
        : (m.what ?? "");
    case "event":
      return t("cash.move.event", { day: formatDate(m.event_day) });
    case "invoice":
    case "event_payment":
      return t("cash.move.invoice", { number: m.what ?? "" });
    case "vat":
      return t("cash.move.vat", { month: formatMonth(`${m.what!.slice(0, 7)}-01`) });
    case "wages":
      return t(m.part === "hmrc" ? "cash.move.hmrc" : "cash.move.wages");
    default:
      return m.what ?? t(`cash.parts.${m.part}`);
  }
}
/** Where it comes from, and its own day when it is counted on another. */
export function moveMeta(t: Say, m: CashMove): string {
  return [
    t(`cash.from.${m.source_kind}`),
    m.state === "ask" || m.state === "kept"
      ? t("cash.move.dueKept", { day: formatDate(m.due_on) })
      : m.due_on < m.on_day
        ? t("cash.move.dueLate", { day: formatDate(m.due_on) })
        : null,
  ]
    .filter(Boolean)
    .join(". ");
}
/** The record that the amount comes from; null when it has none of its own. `payments`: unpaid bills have a list. */
export function moveHref(
  m: CashMove,
  o: { base: string; payments: boolean; events: boolean },
): string | null {
  switch (m.source_kind) {
    case "bill":
      return o.payments ? `${o.base}/costs/${m.source_id}` : null;
    case "delivery":
      return `${o.base}/costs?new=1&delivery=${m.source_id}`;
    case "regular":
      return `${o.base}/costs?tab=monthly&cost=${m.source_id}#cost-${m.source_id}`;
    case "purchase":
      return m.source_id && `${o.base}/capex/${m.source_id}`;
    case "plan":
      return `${o.base}/cash-flow?plan=${m.source_id}`;
    case "invoice":
    case "event_payment":
      return o.events ? `${o.base.replace(/finance$/, "events")}/invoices` : null;
    case "event":
      return o.events ? `${o.base.replace(/finance$/, "events")}/${m.source_id}` : null;
    default:
      return null;
  }
}

export type Scenario = { key: string; title: string; words: string; result: string; bad: boolean };
/** "What if?": the lowest week of the same forecast with one thing different. */
export function scenarios(t: Say, f: CashFlow): Scenario[] {
  const minimum = f.settings.lowest_pence;
  const try_ = (key: string, title: string, change: Change, note?: string): Scenario => {
    const weeks = weeksOf(
      f,
      whatIf(f.moves, change, { today: f.today, vatEvery: f.settings.vat_every }),
    );
    const below = minimum === null ? null : firstBelow(weeks, minimum);
    const under = weeks.find((w) => Math.min(w.close, w.lowDay.pence) < 0);
    return {
      key,
      title,
      words: [
        note,
        below
          ? t("cash.if.below", { week: formatDate(below.start) })
          : minimum !== null
            ? t("cash.if.above")
            : under
              ? t("cash.if.under", { week: formatDate(under.start) })
              : null,
      ]
        .filter(Boolean)
        .join(". "),
      result: t("cash.if.lowest", { amount: pounds(lowestWeek(weeks).lowDay.pence) }),
      bad: below !== null || under !== undefined,
    };
  };
  const sales = f.moves.some((m) => m.source_kind === "sales");
  const events = f.moves.some(
    (m) => m.part === "events" && m.pence > 0 && m.source_kind !== "event_payment",
  );
  // Approved purchases that are not ordered yet: the ones that somebody can still leave out.
  const open = new Map<string, { name: string; pence: number }>();
  for (const m of f.moves)
    if (m.source_kind === "purchase" && m.sure === "expected" && m.source_id)
      open.set(m.source_id, { name: m.what ?? "", pence: Math.abs(m.pence) });
  return [
    ...(sales
      ? [500, 1000, 2000].map((bp) =>
          try_(`sales${bp}`, t("cash.if.sales", { percent: bp / 100 }), { kind: "sales", bp }),
        )
      : []),
    ...(events ? [try_("events", t("cash.if.events"), { kind: "events" })] : []),
    try_("costs", t("cash.if.costs", { percent: 5 }), { kind: "costs", bp: 500 }),
    ...f.asked
      .slice(0, 3)
      .map((p) =>
        try_(
          `buy-${p.id}`,
          t("cash.if.buy", { name: p.name }),
          { kind: "buy", day: p.day, pence: p.pence },
          t("cash.if.buyNote", { amount: pounds(p.pence) }),
        ),
      ),
    ...[...open]
      .sort((a, b) => b[1].pence - a[1].pence)
      .slice(0, 3)
      .map(([id, p]) =>
        try_(
          `without-${id}`,
          t("cash.if.without", { name: p.name }),
          { kind: "without", id },
          t("cash.if.withoutNote", { amount: pounds(p.pence) }),
        ),
      ),
  ];
}

/** What isn't in the forecast or is only a rule of thumb, each with what it is about. */
export function gapWords(t: Say, g: { gap: string; detail: string | null; n: number }): string {
  const day = g.detail && /^\d{4}-\d{2}-\d{2}/.test(g.detail) ? g.detail : null;
  return t(`cash.gaps.${g.gap}`, {
    n: g.n,
    amount: g.gap === "vouchers_everywhere" ? exact(g.n) : pounds(g.n),
    detail: day
      ? ["balance_old", "link_old", "link_typed"].includes(g.gap)
        ? formatDate(day)
        : formatMonth(`${day.slice(0, 7)}-01`)
      : (g.detail ?? ""),
  });
}
/** Nothing to do about it on the page of the accounting software. */
const NOWHERE = ["link_credits", "link_deliveries", "link_beside"];
/** The page where something can be done about it, when that is not a question of the set-up. manages: may open the accounting software. */
export const gapHref = (gap: string, finance: string, manages: boolean): string | null =>
  gap === "budget"
    ? `${finance}/budgets`
    : ["link_typed", "link_twice", "link_back", "link_monthly"].includes(gap)
      ? `${finance}/costs`
      : gap === "link_orders"
        ? `${finance}/capex`
        : gap.startsWith("link_") && !NOWHERE.includes(gap) && manages
          ? `${finance}/setup/accounts`
          : null;
/** What the link to it says: a key of cash.missing. */
export const gapLink = (page: string | null) =>
  ({ "/costs": "costs", "/accounts": "accounts", "/capex": "purchases", "/budgets": "budget" })[
    /\/[a-z-]+$/.exec(page ?? "")?.[0] ?? ""
  ] ?? "answer";
/** Which question of the set-up answers it. */
export const GAP_STEP: Record<string, string> = {
  balance: "balance",
  balance_old: "balance",
  link_beside: "balance",
  lowest: "lowest",
  sales: "sales",
  no_last_year: "sales",
  vat_rates: "rates",
  pay_day: "pay",
  hmrc: "hmrc",
  vat: "vat",
  vat_other: "vat",
  vat_back: "vat",
};

/** What about the money held for others is an estimate, or isn't complete. */
export const heldNotes = (t: Say, f: CashFlow): string[] => [
  ...(f.vouchers_unpriced.count
    ? [
        t("cash.unpriced", {
          count: f.vouchers_unpriced.count,
          amount: exact(f.vouchers_unpriced.pence),
        }),
      ]
    : []),
  ...(f.tips_use && f.tips_note.company_pence > 0
    ? [t("cash.tipsCompany", { amount: exact(f.tips_note.company_pence) })]
    : []),
  ...(f.tips_note.missing ? [t("cash.tipsMissing", { count: f.tips_note.missing })] : []),
];
