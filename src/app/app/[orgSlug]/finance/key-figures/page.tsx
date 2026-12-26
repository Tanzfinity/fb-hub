import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox, type BoxTone } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { FigureTable } from "@/modules/finance/components/figure-table";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { loadSetup } from "@/modules/finance/data";
import type { KeyGroup } from "@/modules/finance/key-figures";
import { loadKeyFigures } from "@/modules/finance/key-load";
import {
  besideWords,
  boxTitle,
  budgetWords,
  leftOut,
  planWord,
  unitWords,
} from "@/modules/finance/key-words";
import { addMonths, formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { placeFrom } from "@/modules/finance/profit-loss";
import type { FinanceSetup } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.key");
  return { title: t("title") };
}

const TONE: Record<KeyGroup, BoxTone> = { rooms: "peach", food_drink: "cream", business: "mauve" };

/** What a manager works out from a month (picture 7), each figure with its formula, or the reason why it is left out. */
export default async function KeyFiguresPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/key-figures">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance");
  const base = `/app/${ws.organisation.slug}/finance/key-figures`;
  const now = monthOf(londonToday());
  const gate = await financeGate(ws, "finance.view", { title: t("key.title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const place = placeFrom(setup, sp.property, current?.id);
  if (place === undefined)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("key.title")} description={t("key.description")} />
        <FinanceTabs ws={ws} />
        <EmptyState title={t("noProperty")} />
      </div>
    );
  const closed = setup.closed_locations.find((l) => l.id === place)?.last_month;
  const last = closed && closed < now ? closed : now;
  // The last whole month to start with: most of the figures wait for the end of one.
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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("key.title")}
        description={t("key.description")}
        actions={<DownloadMenu name={t("key.title")} href={`${base}/download?${query()}`} />}
      />
      <FinanceTabs ws={ws} />
      <MonthBar
        month={month}
        last={last}
        href={(m) => `${base}?${query(m)}`}
        properties={choose ? properties : undefined}
        property={place ?? "all"}
        hidden={{ month: month.slice(0, 7) }}
      />
      <Suspense key={query()} fallback={<Skeleton className="h-[560px] rounded-(--radius-box)" />}>
        <Figures {...{ ws, setup, place, month, now }} />
      </Suspense>
      <FootNote />
    </div>
  );
}

async function Figures({
  ws,
  setup,
  place,
  month,
  now,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  place: string | null;
  month: string;
  now: string;
}) {
  const t = (await getTranslations("finance")) as unknown as Say;
  const loaded = await loadKeyFigures(ws, setup, place, month, now);
  if (!loaded) return <Alert tone="warning">{t("busy")}</Alert>;
  const { boxes, data, plan } = loaded;
  if (data.rows.length === 0)
    return <EmptyState title={t("pl.empty", { period: formatMonth(month) })} />;
  const nameOf = (id: string) =>
    [...setup.locations, ...setup.closed_locations].find((l) => l.id === id)?.name ?? "";
  const left = boxes.flatMap((b) =>
    leftOut(t, b.rows, nameOf).map((x) => ({ ...x, box: boxTitle(t, b.group, place) })),
  );

  return (
    <>
      <div className="flex flex-col gap-3">
        {data.current ? null : <Alert tone="warning">{t("pl.stale")}</Alert>}
        {data.rows.some((r) => r.source === "reopened") ? (
          <Alert tone="info">{t("hidden.reopened")}</Alert>
        ) : null}
        <p className="text-muted-foreground text-sm">
          {[
            month >= now && t("key.openMonth"),
            data.workedOutAt && t("pl.asOf", { when: formatDateTime(data.workedOutAt) }),
            plan ? budgetWords(t, plan.budgets) : t("pl.budget.none"),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>
      <div className="grid gap-5 xl:grid-cols-3 xl:items-start">
        {boxes.map((b) => {
          const title = boxTitle(t, b.group, place);
          const rows = b.rows.filter((r) => r.now.value !== null);
          return (
            <TintBox key={b.group} heading="h2" tone={TONE[b.group]} title={title}>
              {rows.length ? (
                <FigureTable
                  label={title}
                  columns={[
                    t("key.figure"),
                    t("key.actual"),
                    ...(plan ? [t("pl.budget.column")] : []),
                  ]}
                  rows={rows.map((r) => ({
                    key: r.key,
                    name: t(`key.names.${r.key}`),
                    note: [
                      t(`key.formula.${r.key}`) + (besideWords(t, r, nameOf).length ? "." : ""),
                      ...besideWords(t, r, nameOf),
                    ].join(" "),
                    cells: [
                      { value: unitWords(r.unit, r.now.value!) },
                      ...(r.plan ? [{ value: planWord(t, r.unit, r.plan) }] : []),
                    ],
                  }))}
                />
              ) : (
                <BoxBody>
                  <p>{t("key.noneShown")}</p>
                </BoxBody>
              )}
            </TintBox>
          );
        })}
      </div>
      {left.length ? (
        <TintBox heading="h2" tone="cream" title={t("key.leftTitle")}>
          <BoxBody>
            <dl className="flex flex-col gap-3">
              {left.map((x) => (
                <div key={`${x.box} ${x.why}`}>
                  <dt className="font-semibold">
                    {t("key.leftNames", { box: x.box, names: x.names.join(", ") })}
                  </dt>
                  <dd className="text-muted-foreground max-w-4xl">{x.why}</dd>
                </div>
              ))}
            </dl>
          </BoxBody>
        </TintBox>
      ) : null}
    </>
  );
}
