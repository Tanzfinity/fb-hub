import { formatDate } from "@/core/time";
import type { Section } from "@/lib/report-file/model";
import type { Headline } from "./components/dash/headline";
import { pounds } from "./dash-words";
import { exact } from "./day-words";
import type { Say } from "./pl-words";

/** Money held for others: deposits, vouchers and tips. The answer of fin_money_held and its words, on the screen and in a download. Pure. */

/** What people write down themselves: what was there at the end of a day. */
export const TYPED_KINDS = ["room_deposits", "vouchers_other", "tips", "other"] as const;
export type TypedKind = (typeof TYPED_KINDS)[number];
export type HeldKind = "event_deposits" | "spa_vouchers" | TypedKind;

export type HeldRow = {
  kind: HeldKind;
  /** partly: some properties have written nothing down. */
  state: "ok" | "partly" | "not_recorded" | "not_connected";
  /** null: not known. */
  start_pence: number | null;
  /** What was there when it was first written down, in this month. */
  opened_pence: number;
  received_pence: number;
  used_pence: number;
  given_back_pence: number;
  ran_out_pence: number;
  end_pence: number | null;
  /** The oldest of the last days that somebody wrote down. */
  written_on: string | null;
};
export type MoneyHeld = {
  month: string;
  /** The last day of the month, or today. */
  on_day: string;
  today: string;
  kinds: HeldRow[];
  /** Vouchers without a recorded price: what is left of their value, in no total. */
  unpriced: { count: number; pence: number };
  ran_out: { day: string; paid_pence: number; unpriced_count: number; unpriced_pence: number }[];
  /** Deposits of events that are cancelled, or over and never confirmed. */
  no_sale: { count: number; pence: number };
  /** The daily close of the month, to compare. */
  days: { tips: number | null; vouchers_sold: number | null; deposits: number | null };
  /** Vouchers that are good at every property are only in the whole business. */
  elsewhere: boolean;
  /** Written down for exactly this day, for the form. */
  typed: Partial<Record<TypedKind, number>> | null;
};

const isTyped = (k: HeldKind): k is TypedKind => (TYPED_KINDS as readonly string[]).includes(k);
const known = (h: MoneyHeld) => h.kinds.filter((k) => k.end_pence !== null);
const missing = (h: MoneyHeld) =>
  h.kinds.filter((k) => k.state === "not_recorded" || k.state === "partly");
const sum = (rows: HeldRow[], of: (r: HeldRow) => number | null) =>
  rows.reduce((n, r) => n + (of(r) ?? 0), 0);

/** Null: nothing is known. */
export function heldTotals(h: MoneyHeld) {
  const rows = known(h);
  const started = rows.filter((r) => r.start_pence !== null);
  return {
    start: started.length ? sum(started, (r) => r.start_pence) : null,
    opened: sum(rows, (r) => r.opened_pence),
    received: sum(rows, (r) => r.received_pence),
    used: sum(rows, (r) => r.used_pence),
    givenBack: sum(rows, (r) => r.given_back_pence),
    ranOut: sum(rows, (r) => r.ran_out_pence),
    end: rows.length ? sum(rows, (r) => r.end_pence) : null,
  };
}

const COLUMNS = ["start", "received", "used", "givenBack", "ranOut", "end"] as const;
export const heldColumns = (t: Say) => COLUMNS.map((c) => t(`held.columns.${c}`));

export type HeldTableRow = {
  key: string;
  name: string;
  note?: string;
  strong?: boolean;
  cells: { value: string; quiet?: boolean }[];
};
export function heldRows(t: Say, h: MoneyHeld): HeldTableRow[] {
  const quiet = (key: string) => ({ value: t(`held.${key}`), quiet: true });
  const none = { value: "" };
  const money = (n: number | null) => (n === null ? quiet("notRecorded") : { value: exact(n) });
  const rows = h.kinds.map((r): HeldTableRow => {
    const name = t(`held.kinds.${r.kind}`);
    if (r.end_pence === null) {
      const word = quiet(r.state === "not_connected" ? "notConnected" : "notRecorded");
      return { key: r.kind, name, cells: [word, none, none, none, none, word] };
    }
    const typed = isTyped(r.kind);
    const note = [
      typed
        ? t(r.kind === "tips" && h.days.tips !== null ? "held.from.tips" : "held.from.typed", {
            day: formatDate(r.written_on),
          })
        : t(`held.from.${r.kind}`, { day: formatDate(h.on_day) }),
      r.opened_pence !== 0 && t("held.from.first", { amount: exact(r.opened_pence) }),
      r.state === "partly" && t("held.from.partly"),
    ];
    return {
      key: r.kind,
      name,
      note: note.filter(Boolean).join(". "),
      cells: [
        money(r.start_pence),
        money(r.received_pence),
        money(r.used_pence),
        typed ? none : money(r.given_back_pence),
        r.kind === "spa_vouchers" ? money(r.ran_out_pence) : none,
        money(r.end_pence),
      ],
    };
  });
  const s = heldTotals(h);
  return [
    ...rows,
    {
      key: "total",
      name: t("held.total"),
      strong: true,
      ...(s.opened ? { note: t("held.from.first", { amount: exact(s.opened) }) } : {}),
      cells:
        s.end === null
          ? [quiet("notRecorded"), none, none, none, none, quiet("notRecorded")]
          : [s.start, s.received, s.used, s.givenBack, s.ranOut, s.end].map(money),
    },
  ];
}

/** The total in one sentence, and what isn't in it. */
export function heldAnswer(t: Say, h: MoneyHeld): { answer: string; why?: string } {
  const { end } = heldTotals(h);
  const out = [
    ...missing(h).map((r) =>
      t(r.state === "partly" ? "held.answer.some" : "held.answer.kind", {
        kind: t(`held.words.${r.kind}`),
      }),
    ),
    ...(h.unpriced.count ? [t("held.answer.unpriced", { count: h.unpriced.count })] : []),
  ];
  return {
    answer:
      end === null
        ? t("held.answer.nothing")
        : t("held.answer.total", { amount: pounds(end), day: formatDate(h.on_day) }),
    why:
      end !== null && out.length ? t("held.answer.without", { list: out.join(", ") }) : undefined,
  };
}

export function heldFigures(t: Say, h: MoneyHeld): Headline[] {
  const of = (key: string, kinds: HeldKind[]): Headline => {
    const rows = known(h).filter((r) => kinds.includes(r.kind));
    return {
      key,
      label: t(`held.figures.${key}`),
      value: rows.length ? pounds(sum(rows, (r) => r.end_pence)) : t("held.notRecorded"),
    };
  };
  const { end } = heldTotals(h);
  return [
    {
      key: "total",
      label: t("held.figures.total"),
      value: end === null ? t("held.notRecorded") : pounds(end),
      note: t("held.figures.on", { day: formatDate(h.on_day) }),
    },
    of("deposits", ["event_deposits", "room_deposits"]),
    of("vouchers", ["spa_vouchers", "vouchers_other"]),
    of("tips", ["tips"]),
  ];
}

export type HeldTrust = { key: string; title: string; meta: string; word: string; good: boolean };
/** What the total leaves out, or what somebody should look at. */
export function heldTrust(t: Say, h: MoneyHeld): HeldTrust[] {
  const rows: HeldTrust[] = [];
  const add = (key: string, title: string, meta: string, word: string) =>
    rows.push({ key, title, meta, word: t(`held.trust.${word}`), good: false });
  if (h.unpriced.count)
    add(
      "unpriced",
      t("held.trust.unpriced", { count: h.unpriced.count }),
      t("held.trust.unpricedMeta", { amount: exact(h.unpriced.pence) }),
      "left",
    );
  if (h.no_sale.count)
    add(
      "no_sale",
      t("held.trust.noSale", { count: h.no_sale.count }),
      t("held.trust.noSaleMeta", { amount: exact(h.no_sale.pence) }),
      "look",
    );
  for (const r of missing(h))
    add(
      r.kind,
      t(`held.kinds.${r.kind}`),
      t(r.state === "partly" ? "held.trust.partly" : "held.trust.missing"),
      r.state === "partly" ? "some" : "left",
    );
  if (h.elsewhere)
    add("elsewhere", t("held.trust.elsewhere"), t("held.trust.elsewhereMeta"), "left");
  if (!rows.length)
    rows.push({
      key: "all",
      title: t("held.trust.all"),
      meta: t("held.trust.allMeta"),
      word: t("gross.yes"),
      good: true,
    });
  return rows;
}

export const ranOutRows = (t: Say, h: MoneyHeld) =>
  h.ran_out.map((r) => {
    const value = { count: r.unpriced_count, amount: exact(r.unpriced_pence) };
    return {
      key: r.day,
      title: t("held.ranOut.on", { day: formatDate(r.day) }),
      meta: r.unpriced_count
        ? t(r.paid_pence ? "held.ranOut.and" : "held.ranOut.only", value)
        : undefined,
      word: r.paid_pence ? exact(r.paid_pence) : t("held.notRecorded"),
    };
  });

/** What the daily close took in the month, beside the rest and in no total. */
export const dayRows = (t: Say, h: MoneyHeld) =>
  (["tips", "vouchers_sold", "deposits"] as const).flatMap((key) =>
    h.days[key] === null ? [] : [{ key, title: t(`held.days.${key}`), word: exact(h.days[key]) }],
  );

export function heldSections(t: Say, h: MoneyHeld): Section[] {
  const ran = ranOutRows(t, h);
  const days = dayRows(t, h);
  return [
    {
      heading: t("held.how"),
      columns: [{ label: t("held.name"), width: 2 }, ...heldColumns(t).map((label) => ({ label }))],
      rows: heldRows(t, h).map((r) => [
        r.note ? `${r.name} (${r.note})` : r.name,
        ...r.cells.map((c) => c.value),
      ]),
    },
    {
      heading: t("held.trust.title"),
      columns: [
        { label: t("gross.trust.about"), width: 2 },
        { label: t("pl.file.note"), width: 3 },
        { label: t("gross.trust.word") },
      ],
      rows: heldTrust(t, h).map((r) => [r.title, r.meta, r.word]),
    },
    ...(ran.length
      ? [
          {
            heading: t("held.ranOut.title"),
            columns: [
              { label: t("held.ranOut.day"), width: 2 },
              { label: t("pl.file.note"), width: 3 },
              { label: t("held.ranOut.paid") },
            ],
            rows: ran.map((r) => [r.title, r.meta ?? "", r.word]),
          },
        ]
      : []),
    ...(days.length
      ? [
          {
            heading: t("held.days.title"),
            columns: [{ label: t("held.name"), width: 2 }, { label: t("held.days.amount") }],
            rows: days.map((r) => [r.title, r.word]),
          },
        ]
      : []),
  ];
}
