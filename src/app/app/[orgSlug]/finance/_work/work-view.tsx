import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { Alert, Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { can, type Workspace } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { Answer, type Headline } from "@/modules/finance/components/dash/headline";
import { pounds } from "@/modules/finance/dash-words";
import { loadCloseLeft } from "@/modules/finance/close-load";
import { loadMonth } from "@/modules/finance/data";
import { signBelow } from "@/modules/finance/day-close";
import { exact } from "@/modules/finance/day-words";
import { formatMonth } from "@/modules/finance/months";
import { monthGaps } from "@/modules/finance/month-gaps";
import type { FinanceSetup } from "@/modules/finance/setup";
import { loadMoney, loadStockDue, loadToClose } from "./data";

type Props = { ws: Workspace; setup: FinanceSetup; month: string; now: string; base: string };

/** What still has to come in for the month, and the money that is late, in one sentence and up to four figures. */
export async function WorkHead({ ws, setup, month, now, base }: Props) {
  const t = await getTranslations("finance.dash.work");
  const tf = await getTranslations("finance");
  const [loaded, { bills, events }, toClose] = await Promise.all([
    loadMonth(ws, setup, month),
    loadMoney(ws, setup),
    loadToClose(ws, setup, now, month),
  ]);
  if (!loaded) return <Alert tone="warning">{tf("busy")}</Alert>;
  const gaps = monthGaps(setup, loaded, month);
  const missing = [...gaps.counts.values()].reduce((n, c) => n + c, 0);
  const words = formatMonth(month);
  const late = Array.isArray(bills) ? bills.find((g) => g.key === "late") : undefined;
  const ready = toClose?.list.filter((m) => m.missing === 0) ?? [];
  const unknown = !toClose || toClose.list.some((m) => m.missing === null);
  const figures: Headline[] = [
    {
      key: "missing",
      label: t("figure.missing"),
      value: String(missing),
      href: missing ? "#missing" : undefined,
      note: words,
    },
    {
      key: "bills",
      label: t("figure.bills"),
      value: Array.isArray(bills) ? pounds(late?.pence ?? 0) : t(bills ? "failed" : "notRecorded"),
      href: bills ? `${base}/costs?tab=owed` : undefined,
      note: Array.isArray(bills) ? t("bills", { count: late?.bills.length ?? 0 }) : undefined,
    },
    ...(events.error === "hidden"
      ? []
      : [
          {
            key: "events",
            label: t("figure.events"),
            value: events.data ? pounds(events.data.late.pence) : t("failed"),
            note: events.data ? t("invoices", { count: events.data.late.count }) : undefined,
          },
        ]),
    {
      key: "close",
      label: t("figure.close"),
      // None is only said when every month is known.
      value: unknown && !ready.length ? t("notYet") : String(ready.length),
      note:
        [ready.map((m) => formatMonth(m.month)).join(", "), unknown && t("someUnknown")]
          .filter(Boolean)
          .join(". ") || undefined,
    },
  ];
  const shut = setup.whole_business
    ? [null, ...gaps.properties.map((l) => l.id)].every((id) => loaded.closed.includes(id))
    : gaps.properties.every((l) => loaded.closed.includes(l.id));
  return (
    <Answer
      answer={
        missing
          ? t("answer.missing", { month: words, count: missing })
          : t(shut ? "answer.closed" : loaded.current ? "answer.complete" : "answer.unknown", {
              month: words,
            })
      }
      figures={figures}
    />
  );
}

/** Bills to pay, money that events still owe, and months to close. What is missing stands above it. */
export async function WorkView({ ws, setup, month, now, base }: Props) {
  const t = await getTranslations("finance.dash.work");
  const tc = await getTranslations("finance.costs");
  const { bills, events } = await loadMoney(ws, setup);
  const manage = can(ws, "finance.manage");
  const groups = Array.isArray(bills) ? bills : [];
  const all = groups.reduce((n, g) => n + g.pence, 0);
  return (
    <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      <Suspense fallback={<Skeleton className="h-60 rounded-(--radius-box)" />}>
        <DaysToDo {...{ ws, month, now, base }} />
      </Suspense>
      <Suspense fallback={null}>
        <StockToCount {...{ ws, setup, base }} />
      </Suspense>
      {bills === "failed" ? (
        <Alert tone="warning">{t("billsFailed")}</Alert>
      ) : groups.length ? (
        <ListRows
          title={t("toPay")}
          count={`${t("withVat")} ${pounds(all)}`}
          tone="mauve"
          action={
            <Link
              href={`${base}/costs?tab=owed`}
              className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
            >
              {t("markPaid")}
            </Link>
          }
        >
          {groups.map((g) => (
            <ListRow
              key={g.key}
              href={`${base}/costs?tab=owed`}
              title={tc(`owed.groups.${g.key}`)}
              meta={t("bills", { count: g.bills.length })}
              trailing={pounds(g.pence)}
              fullTitle
              phoneFit
            />
          ))}
        </ListRows>
      ) : (
        <TintBox heading="h2" tone="mauve" title={t("toPay")}>
          <BoxBody>
            <p>{t(bills ? "nothingToPay" : manage ? "startPayments" : "askPayments")}</p>
            {bills || !manage || !setup.whole_business ? null : (
              <Button asChild variant="secondary" className="self-start">
                <Link href={`${base}/setup?step=payments`}>{t("openSetup")}</Link>
              </Button>
            )}
          </BoxBody>
        </TintBox>
      )}
      {events.error === "hidden" ? null : events.data ? (
        <ListRows title={t("owedToUs")} count={t("eventInvoices")} tone="cream">
          {(["late", "soon", "later"] as const).map((k) => (
            <ListRow
              key={k}
              title={t(`due.${k}`)}
              meta={t("invoices", { count: events.data[k].count })}
              trailing={pounds(events.data[k].pence)}
              fullTitle
              phoneFit
            />
          ))}
        </ListRows>
      ) : (
        <Alert tone="warning">{t("eventsFailed")}</Alert>
      )}
      <Suspense fallback={<Skeleton className="h-60 rounded-(--radius-box)" />}>
        <ToCloseList {...{ ws, setup, month, now, base }} />
      </Suspense>
    </div>
  );
}

/** The daily close of each property that uses it: days to sign, days that changed or are not closed, and what is not banked. */
async function DaysToDo({ ws, month, now, base }: Omit<Props, "setup">) {
  const t = await getTranslations("finance.close.todo");
  const left = await loadCloseLeft(ws, month);
  if (!left) return <Alert tone="warning">{t("failed")}</Alert>;
  if (!left.length) return null;
  const ym = month.slice(0, 7);
  const rows = left.flatMap((l) => {
    const here = `${base}/daily-close/${l.id}`;
    const list = `${base}/daily-close?month=${ym}&property=${l.id}`;
    const waiting = signBelow(l.to_sign, { month, now, listed: can(ws, "finance.close_day") });
    const mine = waiting.filter((d) => d.mine);
    const others = waiting.length - mine.length;
    // Those that wait for a signature are counted above.
    const open = l.open.filter((d) => !l.to_sign.some((x) => x.day === d));
    return [
      mine.length && { title: t("sign", { n: mine.length }), href: `${here}/${mine[0].day}` },
      others && {
        title: t("waits", { n: others }),
        href: `${here}/${waiting.find((d) => !d.mine)!.day}`,
      },
      l.changed.length && {
        title: t("changed", { n: l.changed.length }),
        href: `${here}/${l.changed[0]}`,
      },
      open.length && {
        title: t("open", { n: open.length, month: formatMonth(month) }),
        href: list,
      },
      l.not_banked_pence > 0 && {
        title: t("bank", { amount: exact(l.not_banked_pence) }),
        href: list,
      },
    ]
      .filter((r) => typeof r === "object")
      .map((r) => ({
        ...r,
        key: `${l.id} ${r.title}`,
        meta: left.length > 1 ? l.name : undefined,
      }));
  });
  if (!rows.length)
    return (
      <TintBox heading="h2" tone="cream" title={t("title")}>
        <BoxBody>
          <p>{t("done")}</p>
        </BoxBody>
      </TintBox>
    );
  return (
    <ListRows title={t("title")} tone="cream">
      {rows.map(({ key, ...r }) => (
        <ListRow key={key} {...r} fullTitle phoneFit />
      ))}
    </ListRows>
  );
}

/** The last days of a month, where stock is counted: without a count its gross profit is only an estimate. */
async function StockToCount({ ws, setup, base }: Pick<Props, "ws" | "setup" | "base">) {
  const t = await getTranslations("finance.close.todo");
  const due = await loadStockDue(ws);
  if (!due) return <Alert tone="warning">{t("countFailed")}</Alert>;
  if (!due.length) return null;
  const mayCount = can(ws, "stock.count") || can(ws, "stock.manage");
  return (
    <ListRows title={t("countTitle")} tone="peach">
      {due.map((d) => (
        <ListRow
          key={d.location_id}
          href={
            mayCount
              ? `/app/${ws.organisation.slug}/stock/stocktakes`
              : `${base}/gross-profit?month=${d.count_by.slice(0, 7)}&property=${d.location_id}`
          }
          title={t("count", { day: formatDate(d.count_by) })}
          meta={[
            setup.locations.length > 1 && setup.locations.find((l) => l.id === d.location_id)?.name,
            t("countMeta"),
          ]
            .filter(Boolean)
            .join(". ")}
          fullTitle
          phoneFit
        />
      ))}
    </ListRows>
  );
}

/** Slower than the rest: each month is brought up to date first. */
async function ToCloseList({ ws, setup, month, now, base }: Props) {
  const t = await getTranslations("finance.dash.work");
  const toClose = await loadToClose(ws, setup, now, month);
  if (!toClose) return <Alert tone="warning">{t("closeBusy")}</Alert>;
  if (!toClose.list.length) return null;
  return (
    <ListRows
      title={t("toClose")}
      description={toClose.more ? t("moreMonths", { count: toClose.more }) : undefined}
      tone="peach"
    >
      {toClose.list.map((m) => (
        <ListRow
          key={m.month}
          href={
            m.missing
              ? `${base}?view=work&month=${m.month.slice(0, 7)}#missing`
              : `${base}/profit-and-loss?month=${m.month.slice(0, 7)}${setup.whole_business ? "&property=all" : ""}#close-month`
          }
          title={formatMonth(m.month)}
          meta={
            m.missing === null
              ? t("workingOut")
              : m.missing
                ? t("things", { count: m.missing })
                : t("everyFigure")
          }
          trailing={m.missing === 0 ? t("ready") : undefined}
          fullTitle
          phoneFit
        />
      ))}
    </ListRows>
  );
}
