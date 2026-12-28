import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionRow, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatDateTime } from "@/core/time";
import {
  cardDifferenceOf,
  cashDifferenceOf,
  checksOf,
  type DayRecord,
  type DaySale,
  type DayTill,
  type DayTotals,
  type HandIn,
} from "../day-close";
import { differenceWords, exact, stopWords } from "../day-words";
import type { Say } from "../pl-words";
import type { SetupLine } from "../setup";
import { PaidOutBillForm } from "./day-forms";
import { FigureTable, type FigureCell, type FigureRow } from "./figure-table";

const say = async () => (await getTranslations("finance.close.day")) as unknown as Say;
const handInWords = (t: Say, list: HandIn[]) =>
  list
    .map((h) => t("handIn", { name: h.by ?? t("somebody"), when: formatDateTime(h.at) }))
    .join("; ");
const gross = (s: DaySale) =>
  s.net_pence === null || s.vat_pence === null ? null : s.net_pence + s.vat_pence;

/** What the day should add up to: sales with VAT, and the money that is no sale. */
export async function DueTable({ record, totals }: { record: DayRecord; totals: DayTotals }) {
  const t = await say();
  const amount = (pence: number | null, word = "due.missing"): FigureCell =>
    pence === null
      ? { value: t(word), tone: word === "notKnown" ? "quiet" : "bad" }
      : { value: exact(pence) };
  const none: FigureCell = { value: "" };
  const { sales, other } = record.figures;
  const at = sales.filter((s) => s.at_till && s.status !== null && s.status !== "not_connected");
  const beside = sales.filter((s) => !s.at_till && s.net_pence !== null);
  const rows: FigureRow[] = [
    ...at.map((s) => ({
      key: s.stream,
      name: t(`streamNames.${s.stream}`),
      note:
        [
          s.food_pence !== null &&
            s.drink_pence !== null &&
            t("due.split", { food: exact(s.food_pence), drink: exact(s.drink_pence) }),
          s.from_system && t("due.till"),
          s.owner === "spa" && t("due.from.spa"),
        ]
          .filter(Boolean)
          .join(". ") || undefined,
      cells: [
        amount(s.net_pence, s.status === "choose_source" ? "due.choose" : "due.missing"),
        amount(s.vat_pence),
        amount(gross(s)),
      ],
    })),
    {
      key: "sales",
      name: t("due.sales"),
      strong: true,
      cells: [
        amount(totals.net, "notKnown"),
        amount(totals.vat, "notKnown"),
        amount(totals.gross, "notKnown"),
      ],
    },
    ...other.map((o) => ({
      key: o.id,
      name: o.payment_id
        ? t("due.eventPayment", { invoice: o.what ?? "" })
        : t(`otherNames.${o.kind}`),
      note: o.payment_id
        ? t(o.undone ? "due.undone" : "due.from.events")
        : [o.what, t(`otherNotes.${o.kind}`)].filter(Boolean).join(". "),
      cells: [none, none, { value: exact(o.pence) }],
    })),
    {
      key: "total",
      name: t("due.total"),
      strong: true,
      cells: [none, none, amount(totals.toAccountFor, "notKnown")],
    },
    ...beside.map((s, i) => ({
      key: `beside-${s.stream}`,
      group: i ? undefined : t("due.beside"),
      name: t(`streamNames.${s.stream}`),
      note: t(s.owner === "events" ? "due.eventsNote" : "due.monthlyNote"),
      cells: [amount(s.net_pence), none, none],
    })),
  ];
  return (
    <TintBox heading="h2" tone="peach" title={t("due.title")} count={t("due.description")}>
      <FigureTable
        label={t("due.title")}
        columns={[t("due.name"), t("due.net"), t("due.vat"), t("due.gross")]}
        rows={rows}
      />
    </TintBox>
  );
}

/** How it was paid: the till reports beside what was counted. */
export async function PaidTable({ record, totals }: { record: DayRecord; totals: DayTotals }) {
  const t = await say();
  const known = (pence: number | null): FigureCell =>
    pence === null ? { value: t("notKnown"), tone: "quiet" } : { value: exact(pence) };
  const off = (pence: number | null): FigureCell => ({
    value: differenceWords(t, pence),
    tone: pence === null ? "quiet" : pence === 0 ? "good" : "bad",
  });
  const none: FigureCell = { value: "" };
  const rows: FigureRow[] = [
    {
      key: "card",
      name: t("payNames.card"),
      note: t("paid.card"),
      cells: [known(totals.cardReported), known(totals.cardCounted), off(totals.cardDifference)],
    },
    {
      key: "cash",
      name: t("payNames.cash"),
      note:
        totals.toBank !== null && totals.paidOut
          ? t("paid.cash", { bank: exact(totals.toBank), out: exact(totals.paidOut) })
          : t("paid.cashNone"),
      cells: [known(totals.cashReported), known(totals.cashCounted), off(totals.cashDifference)],
    },
    ...record.figures.payments.map((p) => ({
      key: p.kind,
      name: t(`payNames.${p.kind}`),
      note: p.kind === "voucher" || p.kind === "guest_account" ? t(`paid.${p.kind}`) : undefined,
      cells: [known(p.pence), none, none],
    })),
    {
      key: "total",
      name: t("paid.total"),
      strong: true,
      cells: [known(totals.reported), none, off(totals.reportDifference)],
    },
  ];
  return (
    <TintBox heading="h2" tone="mauve" title={t("paid.title")}>
      <FigureTable
        label={t("paid.title")}
        columns={[t("paid.name"), t("paid.report"), t("paid.counted"), t("paid.difference")]}
        rows={rows}
      />
    </TintBox>
  );
}

export async function TillsBox({ record, count }: { record: DayRecord; count?: string }) {
  const t = await say();
  const { tills, reason } = record.figures;
  const about = (x: DayTill) => {
    if (x.not_used) return t("tills.notUsed", { reason: x.not_used });
    if (!x.counted) return x.used ? undefined : t("tills.added");
    const name = x.counted_by ?? t("somebody");
    if (x.cash_reported === null)
      return t("tills.noReport", { name, amount: exact(x.counted_pence!) });
    const words = [
      x.said && t("tills.said", { name, reason: x.said }),
      x.reason && (x.said ? x.reason : t("tills.reason", { name, reason: x.reason })),
    ].filter(Boolean);
    if (words.length) return words.join(" ");
    const agrees = !cashDifferenceOf(x) && !cardDifferenceOf(x);
    return t(agrees ? "tills.agrees" : "tills.noReason", { name });
  };
  const word = (x: DayTill) => {
    if (!x.counted) return x.used ? t("tills.waiting") : undefined;
    const cash = cashDifferenceOf(x);
    const card = cardDifferenceOf(x);
    return [
      differenceWords(t, cash),
      card ? `${t("payNames.card")} ${differenceWords(t, card)}` : null,
    ]
      .filter(Boolean)
      .join(", ");
  };
  return (
    <TintBox
      heading="h2"
      tone="cream"
      title={t("tills.title")}
      action={
        count ? (
          <Link
            href={count}
            className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            {t("tills.count")}
          </Link>
        ) : undefined
      }
    >
      <OpenRows>
        {tills.length ? (
          tills.map((x) => (
            <ActionRow
              key={x.id}
              phoneFit
              title={x.name}
              meta={about(x)}
              word={word(x)}
              alert={Boolean(cashDifferenceOf(x) || cardDifferenceOf(x))}
            />
          ))
        ) : (
          <p className="px-5 py-4">{t("tills.none")}</p>
        )}
        {reason ? <p className="px-5 py-4">{t("tills.reports", { reason })}</p> : null}
      </OpenRows>
    </TintBox>
  );
}

/** What was bought with cash from a till. `lines`: the costs this person may enter a bill for. */
export async function PaidOutBox({
  record,
  orgSlug,
  lines,
}: {
  record: DayRecord;
  orgSlug: string;
  lines: SetupLine[] | null;
}) {
  const t = await say();
  const out = record.figures.tills.flatMap((x) => x.paid_out.map((p) => ({ ...p, till: x.name })));
  if (!out.length) return null;
  return (
    <TintBox heading="h2" tone="peach" title={t("out.title")}>
      <OpenRows>
        {out.map((p) =>
          p.bill_id || p.what === null || !lines ? (
            <ActionRow
              key={p.id}
              phoneFit
              title={p.what ?? t("out.pay")}
              meta={[
                t("out.from", { till: p.till }),
                p.pay ? t("out.payNote") : p.bill_id && t("out.isBill"),
              ]
                .filter(Boolean)
                .join(". ")}
              word={exact(p.pence)}
            />
          ) : (
            <OpenRow
              key={p.id}
              phoneFit
              title={p.what}
              meta={t("out.from", { till: p.till })}
              word={exact(p.pence)}
              openLabel={t("out.billShort")}
            >
              <h3 className="mb-3 font-bold">{t("out.bill")}</h3>
              <PaidOutBillForm
                orgSlug={orgSlug}
                id={p.id}
                pence={p.pence}
                what={p.what}
                lines={lines}
              />
            </OpenRow>
          ),
        )}
      </OpenRows>
    </TintBox>
  );
}

export async function ChecksBox({ record, sign }: { record: DayRecord; sign: boolean }) {
  const t = await say();
  const stops = checksOf(record.figures.stops);
  return (
    <TintBox heading="h2" tone="mauve" title={t("checks.title")}>
      <OpenRows>
        {(["sales", "counts", "reports", "reasons"] as const).map((k) => (
          <ActionRow
            key={k}
            title={t(`checks.${k}`)}
            meta={
              stops[k].length ? (
                <ul>
                  {stops[k].map((s, i) => (
                    <li key={i}>{stopWords(t, s)}.</li>
                  ))}
                </ul>
              ) : undefined
            }
            word={t(stops[k].length ? "checks.no" : "checks.yes")}
            alert={stops[k].length > 0}
          />
        ))}
        {sign ? (
          <ActionRow
            title={t("checks.me")}
            meta={
              record.my_part
                ? t(record.second_person ? `checks.${record.my_part}` : "checks.allowed")
                : undefined
            }
            word={t(record.my_part ? "checks.no" : "checks.yes")}
            alert={record.my_part !== null && record.second_person}
          />
        ) : null}
        {record.hand_ins.length ? (
          <ActionRow title={t("checks.earlier")} meta={handInWords(t, record.hand_ins)} />
        ) : null}
      </OpenRows>
    </TintBox>
  );
}

/** Each copy that was signed, with who had handed the day in before it. */
export async function CopiesBox({ versions }: { versions: DayRecord["versions"] }) {
  const t = await say();
  if (!versions.length) return null;
  return (
    <TintBox heading="h2" tone="mauve" title={t("versions.title")}>
      <ul className="divide-border border-border divide-y border-t">
        {versions.map((v) => (
          <li key={v.version} className="px-5 py-3">
            <p className="font-semibold">
              {t("versions.line", {
                n: v.version,
                name: v.signed_by ?? t("somebody"),
                when: formatDateTime(v.signed_at),
              })}
            </p>
            {v.hand_ins.length ? (
              <p className="text-muted-foreground text-sm">
                {t("versions.handedIn", { names: handInWords(t, v.hand_ins) })}
              </p>
            ) : null}
            {v.reopened_reason ? (
              <p className="text-muted-foreground text-sm">
                {t("versions.reopened", {
                  name: v.reopened_by ?? t("somebody"),
                  reason: v.reopened_reason,
                })}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </TintBox>
  );
}

/** A closed day whose sales are not the signed ones any more. */
export async function ChangedAlert({ record, reopen }: { record: DayRecord; reopen: boolean }) {
  const t = await say();
  if (!record.changed.length) return null;
  const words = (pence: number | null) => (pence === null ? t("due.none") : exact(pence));
  return (
    <Alert tone="warning" title={t("changed.title")}>
      {record.changed
        .map((c) =>
          t("changed.line", {
            stream: t(`streamNames.${c.stream}`),
            was: words(c.was),
            now: words(c.now),
          }),
        )
        .join(" ")}{" "}
      {t("changed.body")} {reopen ? null : t("changed.ask")}
    </Alert>
  );
}
