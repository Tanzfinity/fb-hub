// One month of a company beside what its accounting software says, and why the two differ. Pure.
// Every amount is whole pence and what it does to the profit: a cost is negative. An amount that is not there is null, never £0.
import type { ReadChoices, ReadAccount, ReadMonth, ReadPart, LinkReading } from "./link-read";
import { canUse, choiceKey, isOld } from "./link-read";
import type { Split } from "@/core/integrations/accounts/provider";
import { LEFT_OUT, type MatchLine } from "./import/match";
import { addMonths } from "./months";
import { groupOf } from "./overview";
import { buildView, isPartial, type Cell, type Word } from "./profit-loss";
import { lineSection, marginBp, type FinRow, type Section } from "./statement";

/** The rows as they stand on the page; messages: finance.links.figures.rows. */
export const COMPARED = [
  "sales",
  "stock",
  "wages",
  "other",
  "property",
  "unmatched",
  "ebitda",
  "below",
  "leftOut",
  "net",
] as const;
export type Compared = (typeof COMPARED)[number];
type Group = Exclude<Compared, "unmatched" | "ebitda" | "leftOut" | "net">;
const GROUPS: Record<Group, readonly Section[]> = {
  sales: ["sales"],
  stock: ["stock"],
  wages: ["wages"],
  other: ["direct", "shared"],
  property: ["property"],
  below: ["below"],
};
const IN_EBITDA = ["sales", "stock", "wages", "other", "property"] as const;

export type HereCell = {
  pence: number | null;
  /** What stands there without an amount. "none": nobody entered anything. "whole": inside the accounts of the whole business. */
  word: Word | "none" | "whole";
  estimate: boolean;
  /** A budgeted cost in it is not entered, or some of it is not known. */
  partial: boolean;
};
const without = (word: "none" | "whole"): HereCell => ({
  pence: null,
  word,
  estimate: false,
  partial: false,
});
export type Here = Record<Group | "ebitda" | "net", HereCell>;

/** Why the two differ; messages: finance.links.figures.why. */
export const WHYS = [
  "not_matched",
  "only_xero",
  "not_in_xero",
  "changed",
  "spreadsheet",
  "estimate_stock",
  "estimate_wages",
  "estimate",
  "partial",
  "more_cost_xero",
  "more_cost_here",
  "more_wages_xero",
  "more_wages_here",
  "more_sales_xero",
  "more_sales_here",
] as const;
export type Why = (typeof WHYS)[number];
export type ComparedRow = {
  key: Compared;
  here: HereCell | null;
  /** null: no account there. */
  xero: number | null;
  difference: number | null;
  why: Why | null;
  /** Of EBITDA, when both are known. */
  margins?: { here: number; xero: number };
};

/**
 * What Taventra Hub has for one place in this month: the rows of the whole business, of which only this place's count. Of the
 * business itself (`location` null) that is what is not in a property when its accounts are `part` of a split, else all of it.
 */
export function hereOf(
  all: FinRow[],
  { location, part }: Pick<ReadPart, "location" | "part">,
  inUse: string[],
): Here {
  const rows = location === null && !part ? all : all.filter((r) => r.locationId === location);
  const places = location !== null ? [location] : part ? [] : inUse;
  // accounts of the whole business replace what its properties have, and don't say which amount is whose
  const NONE = without(
    location !== null &&
      !rows.length &&
      all.some((r) => r.locationId === null && /^accounts(_and_|$)/.test(r.source))
      ? "whole"
      : "none",
  );
  const view = buildView(rows, { place: location, seesPay: true, inUse: () => places });
  const some = (g: Group) => rows.some((r) => GROUPS[g].includes(lineSection(r.line)));
  const cell = (c: Cell, sign: 1 | -1): HereCell => ({
    // -0 is no amount that anybody knows
    pence: c.pence === null ? null : sign * c.pence || 0,
    word: c.word,
    estimate: c.word === "estimate",
    partial: isPartial(c),
  });
  const group = (g: Exclude<Group, "other" | "below">) =>
    some(g) ? cell(groupOf(view, g), g === "sales" ? 1 : -1) : NONE;
  const others = (["direct", "shared"] as const)
    .filter((k) => rows.some((r) => lineSection(r.line) === k))
    .map((k) => cell(groupOf(view, k), -1));
  const st = view.statement;
  const below = [st.depreciationAmortisation, st.assetSales, st.interest, st.tax];
  const open = below.find((f) => f.pence === null);
  return {
    sales: group("sales"),
    stock: group("stock"),
    wages: group("wages"),
    other: others.length ? others.reduce(together) : NONE,
    property: group("property"),
    below: !some("below")
      ? NONE
      : {
          pence: open
            ? null
            : st.assetSales.pence! -
                st.depreciationAmortisation.pence! -
                st.interest.pence! -
                st.tax.pence! || 0,
          word: open?.state ?? "ok",
          estimate: below.some((f) => f.state === "estimate"),
          partial: false,
        },
    ebitda: rows.length ? cell(groupOf(view, "ebitda"), 1) : NONE,
    net: rows.length
      ? {
          pence: st.netProfit.pence,
          word: st.netProfit.state,
          estimate: st.netProfit.state === "estimate",
          partial: false,
        }
      : NONE,
  };
}
const together = (a: HereCell, b: HereCell): HereCell => ({
  pence: a.pence === null || b.pence === null ? null : a.pence + b.pence,
  word: a.pence === null ? a.word : b.word,
  estimate: a.estimate || b.estimate,
  partial: a.partial || b.partial,
});

/** One place of what was read, by the lines that are chosen now, beside what is here. */
export function compare(
  part: Pick<ReadPart, "location" | "now_source">,
  here: Here,
  accounts: ReadAccount[],
  choices: ReadChoices,
  /** The two are not about the same: nothing is compared. */
  unlike = false,
): ComparedRow[] {
  const mine = accounts.filter((a) => a.location_id === part.location);
  const lineOf = (a: ReadAccount): MatchLine | null =>
    choices[choiceKey(a.location_id, a.account_key)]?.line ?? null;
  const sum = (pick: (line: MatchLine | null) => boolean) => {
    const list = mine.filter((a) => pick(lineOf(a)));
    return list.length ? list.reduce((n, a) => n + a.amount_pence, 0) : null;
  };
  const inGroup = (g: Group) => (line: MatchLine | null) =>
    line !== null && line !== LEFT_OUT && GROUPS[g].includes(lineSection(line));
  const unmatched = sum((l) => l === null);
  const open = unmatched !== null;
  /** The most that accounts without a line can explain. */
  const loose = mine.reduce((n, a) => n + (lineOf(a) === null ? Math.abs(a.amount_pence) : 0), 0);
  const row = (key: Compared, xero: number | null, mineHere: HereCell | null): ComparedRow => {
    const known = !unlike && xero !== null && mineHere?.pence != null;
    return {
      key,
      here: mineHere,
      xero,
      difference: known ? xero - mineHere.pence! : null,
      why: null,
    };
  };
  const rows: ComparedRow[] = [];
  for (const key of COMPARED) {
    if (key === "unmatched" || key === "leftOut") {
      const pence = key === "unmatched" ? unmatched : sum((l) => l === LEFT_OUT);
      if (pence !== null) rows.push(row(key, pence, null));
    } else if (key === "ebitda") {
      const xero =
        open || mine.length === 0
          ? null
          : IN_EBITDA.reduce((n, g) => n + (sum(inGroup(g)) ?? 0), 0);
      const r = row(key, xero, here.ebitda);
      const [a, b] = [
        marginBp(here.ebitda.pence, here.sales.pence),
        marginBp(xero, sum(inGroup("sales"))),
      ];
      if (r.difference !== null && a !== null && b !== null) r.margins = { here: a, xero: b };
      if (open && !unlike) r.why = "not_matched";
      rows.push(r);
    } else if (key === "net")
      rows.push(
        row(key, mine.length ? mine.reduce((n, a) => n + a.amount_pence, 0) : null, here.net),
      );
    else {
      const r = row(key, sum(inGroup(key)), here[key]);
      // nothing on either side says nothing
      if (r.xero === null && /^(none|whole)$/.test(r.here!.word) && key !== "sales") continue;
      rows.push(unlike ? r : { ...r, why: whyOf(key, r, part.now_source, open ? loose : null) });
    }
  }
  return rows;
}

function whyOf(
  key: Group,
  { here, xero, difference }: ComparedRow,
  source: ReadPart["now_source"],
  /** null: every account has a line. */
  loose: number | null,
): Why | null {
  if (difference === 0 || (xero === null && here!.pence === null)) return null;
  if (xero === null && here!.pence === 0) return null;
  // an account without a line could be the whole difference
  if (loose !== null && (difference === null || Math.abs(difference) <= loose))
    return "not_matched";
  if (xero === null) return "not_in_xero";
  if (here!.word === "none") return "only_xero";
  if (difference === null) return null;
  if (source === "link") return "changed";
  if (source === "file") return "spreadsheet";
  if (here!.partial) return "partial";
  if (here!.estimate)
    return key === "stock" ? "estimate_stock" : key === "wages" ? "estimate_wages" : "estimate";
  if (key === "sales") return difference > 0 ? "more_sales_xero" : "more_sales_here";
  if (key === "wages") return difference < 0 ? "more_wages_xero" : "more_wages_here";
  return difference < 0 ? "more_cost_xero" : "more_cost_here";
}

/** The parts of a month under each other, and whether they are what Xero itself calls its net profit. */
export function addsUp(m: Pick<ReadMonth, "parts" | "own_pence">) {
  const parts = m.parts.filter((p) => p.state !== "ends");
  const any = parts.some((p) => p.pence !== null);
  return {
    parts,
    own: any ? m.own_pence : null,
    agrees: any && parts.reduce((n, p) => n + (p.pence ?? 0), 0) === m.own_pence,
  };
}

/** Closed with accounts that are different now. A month closed on Taventra Hub's own figures is only another set of figures. */
export const differsSince = (m: Pick<ReadMonth, "parts">) =>
  m.parts.some((p) => p.state === "locked" && p.now_source !== null);

/** By how much the closed places of a month are different since; null: nobody can say in one amount. */
export const closedDifference = (m: Pick<ReadMonth, "parts">) => {
  const closed = m.parts.filter((p) => p.state === "locked");
  // split in another way since: what stands at another place now is no difference
  const moved =
    closed.some((p) => p.accounts === 0) &&
    m.parts.some((p) => p.state !== "locked" && p.accounts > 0);
  const sum = moved
    ? null
    : closed
        .map((p) => p.difference_pence)
        .reduce<number | null>((n, d) => (n === null || d === null ? null : n + d), 0);
  // two differences that cancel each other are still differences
  return sum === 0 ? null : sum;
};

/** The place to show first: the one chosen at the top of Taventra Hub, unless nothing is different there and something is elsewhere. */
export function firstPlace<P extends Pick<ReadPart, "location" | "state">>(
  places: P[],
  chosen: string | null,
): P {
  const differs = places.filter((p) => p.state !== "same" && p.state !== "left_out");
  const mine = (p: P) => p.location !== null && p.location === chosen;
  return differs.find(mine) ?? differs[0] ?? places.find(mine) ?? places[0];
}

/** The business itself pays for every company, one Xero organisation is one company. */
export const isUnlike = (part: Pick<ReadPart, "location">, companies: number) =>
  part.location === null && companies > 1;

/** What can be done with a month: its figures can be used, only its matches can be saved, or nothing. */
export const mayDo = (l: LinkReading, m: ReadMonth): "use" | "match" | null =>
  canUse(l, m)
    ? "use"
    : l.blocked === null &&
        m.blocked === null &&
        m.problem === null &&
        (m.state === "same" || m.state === "left_out")
      ? "match"
      : null;

/** The wages of a place can be told to others only with the number of people behind them. */
export const hasWages = (accounts: ReadAccount[], choices: ReadChoices, location: string | null) =>
  accounts.some((a) => {
    const line = choices[choiceKey(a.location_id, a.account_key)]?.line;
    return a.location_id === location && (line === "wages" || line === "employer_costs");
  });

/** The property of each part of a split in Xero: the saved one, else the one of the same name. "": the whole company. */
export const startingPlaces = (
  split: Split,
  saved: LinkReading["split"],
  places: { id: string; name: string }[],
): Record<string, string> => {
  const plain = (name: string) => name.trim().toLowerCase();
  return Object.fromEntries(
    split.options.map((o) => [
      o.id,
      (saved?.id === split.id
        ? saved.options.find((s) => s.id === o.id)?.location
        : places.find((p) => plain(p.name) === plain(o.name))?.id) ?? "",
    ]),
  );
};

/** How many months back Xero is read, this one included (public.fin_link_claim). */
export const MONTHS_READ = 14;
export type AccountsPlace = {
  location_id: string | null;
  month: string;
  read_at: string;
  live: boolean;
};
/** Where the figures on a page came from: the reading longest ago, apart for what nobody reads any more. */
export function readingsOf(
  places: AccountsPlace[],
  /** null: every place. */
  place: string | null,
  now: { month: string; at: Date },
): { readAt: string; state: "fresh" | "old" | "ended" }[] {
  const mine = places.filter((p) => place === null || p.location_id === place);
  return [true, false].flatMap((live): { readAt: string; state: "fresh" | "old" | "ended" }[] => {
    const list = mine.filter((p) => p.live === live);
    const oldest = (l: AccountsPlace[]) =>
      l.map((p) => p.read_at).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    if (!list.length) return [];
    if (!live) return [{ readAt: oldest(list), state: "ended" }];
    // months before those are not read again, so their day says nothing about the connection
    const inReach = list.filter((p) => p.month >= addMonths(now.month, 1 - MONTHS_READ));
    const readAt = oldest(inReach.length ? inReach : list);
    return [
      {
        readAt,
        state: inReach.length && isOld(readAt, now.at) ? "old" : "fresh",
      },
    ];
  });
}
