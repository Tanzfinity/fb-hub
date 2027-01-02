import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { LeftOutNote } from "@/modules/finance/components/left-out";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { addDays, formatDate, londonToday } from "@/core/time";
import { Answer } from "@/modules/finance/components/dash/headline";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { FigureTable } from "@/modules/finance/components/figure-table";
import {
  FoodSplitForm,
  StockValuesForm,
  type StockEnd,
} from "@/modules/finance/components/gross-forms";
import { HiddenWhy } from "@/modules/finance/components/hidden-why";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { loadSetup } from "@/modules/finance/data";
import { exact } from "@/modules/finance/day-words";
import { loadGross, type GrossLoaded } from "@/modules/finance/gross-load";
import { STOCK_LINES } from "@/modules/finance/gross-profit";
import {
  answerOf,
  columnNames,
  figuresOf,
  grossRows,
  lateWords,
  trendOf,
  trustOf,
} from "@/modules/finance/gross-words";
import { addMonths, formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { placeFrom } from "@/modules/finance/profit-loss";
import type { FinanceSetup } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.gross");
  return { title: t("title") };
}

type View = {
  ws: Workspace;
  setup: FinanceSetup;
  t: Say;
  place: string | null;
  month: string;
  now: string;
};

/** How the gross profit of food and drink is worked out: what was there, what came in, what is left, and whether it was counted. */
export default async function GrossProfitPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/gross-profit">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = (await getTranslations("finance")) as unknown as Say;
  const base = `/app/${ws.organisation.slug}/finance/gross-profit`;
  const profit = `/app/${ws.organisation.slug}/finance/profit-and-loss`;
  const now = monthOf(londonToday());
  const gate = await financeGate(ws, "finance.view", { title: t("gross.title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const place = placeFrom(setup, sp.property, current?.id);
  if (place === undefined)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          back={{ href: profit, label: t("pl.title") }}
          title={t("gross.title")}
          description={t("gross.description")}
        />
        <FinanceTabs ws={ws} />
        <EmptyState title={t("noProperty")} />
      </div>
    );
  const closed = setup.closed_locations.find((l) => l.id === place)?.last_month;
  const last = closed && closed < now ? closed : now;
  // The last whole month to start with: stock is counted at the end of one.
  const month = sp.month ? parseMonth(sp.month, last) : last < now ? last : addMonths(now, -1);
  const query = (m = month) =>
    new URLSearchParams({ month: m.slice(0, 7), property: place ?? "all" }).toString();
  const properties = [
    ...(setup.whole_business ? [{ value: "all", label: t("allProperties") }] : []),
    ...[...setup.locations, ...setup.closed_locations.filter((l) => l.id === place)].map((l) => ({
      value: l.id,
      label: l.name,
    })),
  ];
  const choose = properties.length > (setup.whole_business ? 2 : 1);
  const view: View = { ws, setup, t, place, month, now };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: `${profit}?${query()}`, label: t("pl.title") }}
        title={t("gross.title")}
        description={t("gross.description")}
        actions={<DownloadMenu name={t("gross.title")} href={`${base}/download?${query()}`} />}
        visual={
          <div className="flex flex-col gap-4">
            <MonthBar
              month={month}
              last={last}
              href={(m) => `${base}?${query(m)}`}
              properties={choose ? properties : undefined}
              property={place ?? "all"}
              hidden={{ month: month.slice(0, 7) }}
            />
            <Suspense key={query()} fallback={<Skeleton className="h-36 lg:h-28" />}>
              <Head {...view} />
            </Suspense>
          </div>
        }
      />
      <FinanceTabs ws={ws} />
      <Suspense key={query()} fallback={<Skeleton className="h-[560px] rounded-(--radius-box)" />}>
        <Workings {...view} />
      </Suspense>
      <FootNote />
    </div>
  );
}

async function Head({ ws, setup, t, place, month, now }: View) {
  const loaded = await loadGross(ws, setup, t, place, month, now);
  // Said once, in the place of the table.
  if (!loaded || loaded.g.nothing) return null;
  return (
    <Answer
      answer={answerOf(t, loaded.g, { open: month >= now })}
      why={loaded.why ?? undefined}
      figures={figuresOf(t, loaded.g, loaded.plan)}
    />
  );
}

async function Workings({ ws, setup, t, place, month, now }: View) {
  const loaded = await loadGross(ws, setup, t, place, month, now);
  if (!loaded) return <Alert tone="warning">{t("busy")}</Alert>;
  const { g, key, months } = loaded;
  const names = [...setup.locations, ...setup.closed_locations];
  if (g.nothing)
    return <EmptyState title={t("gross.answer.nothing", { month: formatMonth(month) })} />;
  const trust = trustOf(t, g, {
    nameOf: (id) => names.find((l) => l.id === id)?.name ?? "",
    several: loaded.worked.properties.length > 1,
    before: months.at(-2)?.g ?? null,
  });
  const trend = trendOf(t, months);
  const { waste } = g;
  const inside = [
    { key: "food", pence: waste.food },
    { key: "drink", pence: waste.drink },
    ...(waste.other ? [{ key: "other", pence: waste.other }] : []),
    ...(waste.given ? [{ key: "given", pence: waste.given }] : []),
  ];
  const late = lateWords(t, g.late);
  const stock = `/app/${ws.organisation.slug}/stock/stocktakes`;
  const mayCount = g.counts && (can(ws, "stock.count") || can(ws, "stock.manage"));

  return (
    <>
      {key.data.current ? null : <Alert tone="warning">{t("pl.stale")}</Alert>}
      <HiddenWhy t={t} views={[key.view]} />
      <Suspense fallback={null}>
        <LeftOutNote ws={ws} place={place} periods={[{ from: months[0].month, to: month }]} />
      </Suspense>
      <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <TintBox heading="h2" tone="peach" title={t("gross.how")} count={t("gross.withoutVat")}>
            <FigureTable
              label={t("gross.how")}
              level
              columns={[t("gross.name"), ...columnNames(t, g)]}
              rows={grossRows(t, g).map((r) => ({
                key: r.key,
                name: r.name,
                strong: r.strong,
                note: r.note,
                cells: r.cells.map((c, i) => ({
                  value: c.value,
                  tone: c.quiet ? ("quiet" as const) : undefined,
                  unit: i === 0 && c.value ? columnNames(t, g)[0].toLowerCase() : undefined,
                })),
              }))}
            />
          </TintBox>
          <Forms {...{ ws, setup, t, place, month, now }} loaded={loaded} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {g.counts ? (
            <TintBox heading="h2" tone="cream" title={t("gross.inside.title")}>
              <OpenRows>
                {inside.map((x) => (
                  <ActionRow
                    key={x.key}
                    title={t(`gross.inside.${x.key}`)}
                    meta={x.pence ? t("gross.inside.already") : undefined}
                    word={exact(x.pence)}
                    phoneFit
                  />
                ))}
              </OpenRows>
            </TintBox>
          ) : null}
          <TintBox
            heading="h2"
            tone="mauve"
            title={t("gross.trust.title")}
            action={
              mayCount ? (
                <Link
                  href={stock}
                  className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                >
                  {t("gross.trust.count")}
                </Link>
              ) : undefined
            }
          >
            <OpenRows>
              {trust.map((r) => (
                <ActionRow
                  key={r.key}
                  title={r.title}
                  meta={r.meta}
                  word={<Badge tone={r.good ? "success" : "accent"}>{r.word}</Badge>}
                  phoneFit
                />
              ))}
              {late ? (
                <ActionRow key="late" title={t("gross.trust.late")} meta={late} phoneFit />
              ) : null}
            </OpenRows>
          </TintBox>
          <TintBox heading="h2" tone="peach" title={trend.title}>
            <OpenRows>
              {trend.rows.map((r) => (
                <ActionRow key={r.key} title={r.name} word={r.value} phoneFit />
              ))}
            </OpenRows>
          </TintBox>
        </div>
      </div>
    </>
  );
}

/** For a business that doesn't count its stock in Taventra, or whose till doesn't say what was food. */
function Forms({ ws, setup, t, place, month, now, loaded }: View & { loaded: GrossLoaded }) {
  if (!can(ws, "finance.bills")) return null;
  const { properties } = loaded.worked;
  const open = properties.filter((p) => p.location_id && !p.locked && p.lines);
  // Whose sales are split by the daily close needs nothing typed.
  const asks = (p: (typeof open)[number]) =>
    p.types || (p.split?.from !== "days" && soldBy(p) !== null);
  if (place === null && open.length > 1)
    return open.some(asks) ? (
      <p className="text-muted-foreground text-sm">{t("gross.choose")}</p>
    ) : null;
  const [p] = open;
  if (!p || (place === null && properties.length > 1 && !setup.whole_business)) return null;
  const at = { orgSlug: ws.organisation.slug, location: p.location_id!, month };
  const over = month < now;
  const day = (end: "start" | "end") =>
    formatDate(addDays(end === "start" ? month : addMonths(month, 1), -1));
  const other = p.lines!.stock_other;
  const lines = STOCK_LINES.filter(
    (l) =>
      l !== "stock_other" ||
      (other &&
        (other.status !== "none" || other.start_pence !== null || other.end_pence !== null)),
  );
  // What was counted in Stock isn't typed as well.
  const ends = (["start", ...(over ? ["end" as const] : [])] as const).map((end): StockEnd => ({
    at: end,
    day: day(end),
    values: lines
      .filter((l) => p.lines![l] && p.lines![l]![`${end}_state`] !== "counted")
      .map((line) => {
        const x = p.lines![line]!;
        return { line, pence: x[`${end}_state`] === "typed" ? x[`${end}_pence`] : null };
      }),
  }));
  const total = soldBy(p);
  return (
    <>
      {p.types && ends.some((e) => e.values.length) ? (
        <TintBox id="stock-values" heading="h2" tone="cream" title={t("gross.type.title")}>
          <BoxBody>
            <p className="max-w-3xl">
              {[
                t("gross.type.about"),
                !over && t("gross.type.notOver", { month: formatMonth(month) }),
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
            <StockValuesForm {...at} ends={ends.filter((e) => e.values.length)} />
          </BoxBody>
        </TintBox>
      ) : null}
      {total !== null && p.split?.from !== "days" ? (
        <TintBox id="food-sales-box" heading="h2" tone="cream" title={t("gross.split.title")}>
          <BoxBody>
            <p className="max-w-3xl">
              {t("gross.split.about", { month: formatMonth(month), amount: exact(total) })}
            </p>
            <FoodSplitForm {...at} total={total} food={p.split?.food_pence ?? null} />
          </BoxBody>
        </TintBox>
      ) : null}
    </>
  );
}

/** The food and drink sales of a property; null without any. */
function soldBy(p: GrossLoaded["worked"]["properties"][number]): number | null {
  const rows = p.rows.filter((r) => r.line === "sales_food_drink");
  if (!rows.length || rows.some((r) => r.amount_pence === null)) return null;
  return rows.reduce((n, r) => n + r.amount_pence!, 0) || null;
}
