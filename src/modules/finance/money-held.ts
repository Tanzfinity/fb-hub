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
/** spa_unpriced: vouchers whose price nobody recorded, by the value that is left. */
export type HeldKind = "event_deposits" | "spa_vouchers" | "spa_unpriced" | TypedKind;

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
  /** Deposits that were kept, of events without a sale. */
  kept_pence: number;
  /** What vouchers paid for treatments that the guest didn't come to. */
  no_show_pence: number;
  /** Tips: the part of the end that is the company's own amount, for properties that have none. */
  company_pence: number;
  /** Tips: somebody typed an amount in the cash flow that counts, and this person may not see the cash flow. */
  hidden: boolean;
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
  /** Vouchers without a recorded price: what is left of their value. It is in the total, as an estimate. */
  unpriced: { count: number; pence: number };
  ran_out: { day: string; paid_pence: number; unpriced_count: number; unpriced_pence: number }[];
  /** What left without a sale and wasn't given back. */
  kept: { day: string; what: "deposit" | "no_show"; pence: number }[];
  /** The invoices of these deposits, the oldest first, up to 20. */
  to_answer: { id: string; pence: number }[];
  /** Deposits of events that are cancelled, or over and never confirmed, until somebody says what happened. */
  no_sale: { count: number; pence: number };
  /** A credit note says so and nobody has given it back. Only for today: the cash flow takes it as given back today. */
  owed_back_pence: number;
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
const off = (h: MoneyHeld) => h.kinds.filter((k) => k.state === "not_connected" && !hidden(k));
/** A line of its own only while there is such a voucher. */
const hidden = (r: HeldRow) =>
  r.kind === "spa_unpriced" &&
  !r.start_pence &&
  !r.end_pence &&
  !r.received_pence &&
  !r.used_pence &&
  !r.ran_out_pence;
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
    kept: sum(rows, (r) => r.kept_pence + r.no_show_pence),
    end: rows.length ? sum(rows, (r) => r.end_pence) : null,
  };
}

const COLUMNS = ["start", "received", "used", "givenBack", "ranOut", "kept", "end"] as const;
export const heldColumns = (t: Say) => COLUMNS.map((c) => t(`held.columns.${c}`));

export type HeldTableRow = {
  key: string;
  name: string;
  note?: string;
  strong?: boolean;
  /** pence: the same amount as a number, for a spreadsheet. */
  cells: { value: string; pence?: number; quiet?: boolean }[];
};
export function heldRows(t: Say, h: MoneyHeld): HeldTableRow[] {
  const quiet = (key: string) => ({ value: t(`held.${key}`), quiet: true });
  const none = { value: "" };
  const money = (n: number | null) =>
    n === null ? quiet("notRecorded") : { value: exact(n), pence: n };
  const rows = h.kinds
    .filter((r) => !hidden(r))
    .map((r): HeldTableRow => {
      const name = t(`held.kinds.${r.kind}`);
      if (r.end_pence === null) {
        const word = quiet(
          r.hidden ? "forCompany" : r.state === "not_connected" ? "notConnected" : "notRecorded",
        );
        return {
          key: r.kind,
          name,
          cells: [r.hidden ? none : word, none, none, none, none, none, word],
        };
      }
      const typed = isTyped(r.kind);
      const note = [
        typed
          ? t(r.kind === "tips" && h.days.tips !== null ? "held.from.tips" : "held.from.typed", {
              day: formatDate(r.written_on),
            })
          : t(`held.from.${r.kind}`, { day: formatDate(h.on_day) }),
        r.opened_pence !== 0 && t("held.from.first", { amount: exact(r.opened_pence) }),
        r.company_pence > 0 && t("held.from.company", { amount: exact(r.company_pence) }),
        r.no_show_pence > 0 && t("held.from.noShow", { amount: exact(r.no_show_pence) }),
        r.state === "partly" && t(r.hidden ? "held.from.hidden" : "held.from.partly"),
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
          r.kind.startsWith("spa_") ? money(r.ran_out_pence) : none,
          typed ? none : money(r.kept_pence + r.no_show_pence),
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
          ? [quiet("notRecorded"), none, none, none, none, none, quiet("notRecorded")]
          : [s.start, s.received, s.used, s.givenBack, s.ranOut, s.kept, s.end].map(money),
    },
  ];
}

/** The total in one sentence, and what isn't in it. */
export function heldAnswer(t: Say, h: MoneyHeld): { answer: string; why?: string } {
  const { end } = heldTotals(h);
  const without = off(h);
  const words = (r: HeldRow) => t(`held.words.${r.kind}`);
  const out = missing(h).map((r) =>
    r.hidden
      ? t("held.answer.forCompany", { kind: words(r) })
      : r.state === "partly"
        ? t("held.answer.some", { kind: words(r) })
        : words(r),
  );
  const why = [
    without.length && t("held.answer.off", { list: without.map(words).join(", ") }),
    (end !== null || h.kinds.some((r) => r.hidden)) &&
      out.length &&
      t("held.answer.without", { list: out.join(", ") }),
    end !== null &&
      h.unpriced.count &&
      t("held.answer.unpriced", { count: h.unpriced.count, amount: exact(h.unpriced.pence) }),
  ].filter(Boolean);
  const said = { amount: end === null ? "" : pounds(end), day: formatDate(h.on_day) };
  return {
    answer: t(
      end === null
        ? "held.answer.nothing"
        : without.length || out.length
          ? "held.answer.part"
          : "held.answer.total",
      said,
    ),
    why: why.length ? why.join(" ") : undefined,
  };
}

export function heldFigures(t: Say, h: MoneyHeld): Headline[] {
  const { end } = heldTotals(h);
  const gone = off(h);
  const of = (key: string, kinds: HeldKind[]): Headline => {
    const rows = known(h).filter((r) => kinds.includes(r.kind));
    const without = gone.filter((r) => kinds.includes(r.kind));
    const hidden = h.kinds.some((r) => r.hidden && kinds.includes(r.kind));
    return {
      key,
      label: t(`held.figures.${key}`),
      value: rows.length
        ? pounds(sum(rows, (r) => r.end_pence))
        : t(hidden ? "held.notShown" : without.length ? "held.notConnected" : "held.notRecorded"),
      note: hidden
        ? t(rows.length ? "held.figures.withoutCompany" : "held.forCompany")
        : rows.length && without.length
          ? t("held.figures.without", { kind: t(`held.words.${without[0].kind}`) })
          : undefined,
    };
  };
  return [
    {
      key: "total",
      label: t("held.figures.total"),
      value: end === null ? t("held.notRecorded") : pounds(end),
      note: t(gone.length ? "held.figures.part" : "held.figures.on", {
        day: formatDate(h.on_day),
      }),
    },
    of("deposits", ["event_deposits", "room_deposits"]),
    of("vouchers", ["spa_vouchers", "spa_unpriced", "vouchers_other"]),
    of("tips", ["tips"]),
  ];
}

/** The cash flow holds back the same total only for the one company there is, as a whole, today. */
export const sameAsCash = (
  setup: { companies: { archived: boolean }[] },
  place: string | null,
  h: Pick<MoneyHeld, "on_day" | "today">,
) =>
  place === null && h.on_day === h.today && setup.companies.filter((c) => !c.archived).length === 1;

export type HeldTrust = { key: string; title: string; meta: string; word: string; good: boolean };
/** What the total leaves out, or what somebody should look at. same: the page shows what the cash flow holds back, too. */
export function heldTrust(t: Say, h: MoneyHeld, same = false): HeldTrust[] {
  const rows: HeldTrust[] = [];
  const add = (key: string, title: string, meta: string, word: string) =>
    rows.push({ key, title, meta, word: t(`held.trust.${word}`), good: false });
  for (const r of off(h))
    add(r.kind, t(`held.kinds.${r.kind}`), t(`held.trust.off.${r.kind}`), "notConnected");
  if (h.unpriced.count)
    add(
      "unpriced",
      t("held.trust.unpriced", { count: h.unpriced.count }),
      t("held.trust.unpricedMeta", { amount: exact(h.unpriced.pence) }),
      "estimate",
    );
  if (h.no_sale.count)
    add(
      "no_sale",
      t("held.trust.noSale", { count: h.no_sale.count }),
      t("held.trust.noSaleMeta", { amount: exact(h.no_sale.pence) }),
      "look",
    );
  if (h.owed_back_pence)
    add(
      "owed",
      t("held.trust.owed"),
      t("held.trust.owedMeta", { amount: exact(h.owed_back_pence) }),
      "look",
    );
  for (const r of missing(h))
    add(
      r.kind,
      t(`held.kinds.${r.kind}`),
      t(
        r.hidden
          ? "held.trust.hidden"
          : r.state === "partly"
            ? "held.trust.partly"
            : "held.trust.missing",
      ),
      r.state === "partly" ? "some" : "left",
    );
  const ofCompany = sum(h.kinds, (r) => r.company_pence);
  if (ofCompany > 0)
    add(
      "company",
      t("held.trust.company"),
      t("held.trust.companyMeta", { amount: exact(ofCompany) }),
      "estimate",
    );
  if (h.elsewhere)
    add("elsewhere", t("held.trust.elsewhere"), t("held.trust.elsewhereMeta"), "left");
  if (!rows.length)
    rows.push({
      key: "all",
      title: t("held.trust.all"),
      meta: t(same ? "held.trust.allMeta" : "held.trust.allShort"),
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
      pence: r.paid_pence || undefined,
    };
  });

/** Deposits that were kept and treatments without a guest: gone from the money held, and no sale. */
export const keptRows = (t: Say, h: MoneyHeld) =>
  h.kept.map((r) => ({
    key: `${r.day} ${r.what}`,
    title: t(`held.kept.${r.what}`, { day: formatDate(r.day) }),
    word: exact(r.pence),
    pence: r.pence,
  }));

/** What the daily close took in the month, beside the rest and in no total. */
export const dayRows = (t: Say, h: MoneyHeld) =>
  (["tips", "vouchers_sold", "deposits"] as const).flatMap((key) =>
    h.days[key] === null
      ? []
      : [{ key, title: t(`held.days.${key}`), word: exact(h.days[key]), pence: h.days[key] }],
  );

export function heldSections(t: Say, h: MoneyHeld, same = false): Section[] {
  const kept = keptRows(t, h);
  const ran = ranOutRows(t, h);
  const days = dayRows(t, h);
  return [
    {
      heading: t("held.how"),
      columns: [
        { label: t("held.name"), width: 2 },
        ...heldColumns(t).map((label) => ({ label, kind: "pence" as const })),
      ],
      rows: heldRows(t, h).map((r) => [
        r.note ? `${r.name} (${r.note})` : r.name,
        ...r.cells.map((c) => c.pence ?? c.value),
      ]),
    },
    {
      heading: t("held.trust.title"),
      columns: [
        { label: t("gross.trust.about"), width: 2 },
        { label: t("pl.file.note"), width: 3 },
        { label: t("gross.trust.word") },
      ],
      rows: heldTrust(t, h, same).map((r) => [r.title, r.meta, r.word]),
    },
    ...(ran.length
      ? [
          {
            heading: t("held.ranOut.title"),
            columns: [
              { label: t("held.ranOut.day"), width: 2 },
              { label: t("pl.file.note"), width: 3 },
              { label: t("held.ranOut.paid"), kind: "pence" as const },
            ],
            rows: ran.map((r) => [r.title, r.meta ?? "", r.pence ?? r.word]),
          },
        ]
      : []),
    ...(kept.length
      ? [
          {
            heading: t("held.kept.title"),
            columns: [
              { label: t("held.kept.what"), width: 3 },
              { label: t("held.kept.amount"), kind: "pence" as const },
            ],
            rows: kept.map((r) => [r.title, r.pence]),
          },
        ]
      : []),
    ...(days.length
      ? [
          {
            heading: t("held.days.title"),
            columns: [
              { label: t("held.name"), width: 2 },
              { label: t("held.days.amount"), kind: "pence" as const },
            ],
            rows: days.map((r) => [r.title, r.pence]),
          },
        ]
      : []),
  ];
}
