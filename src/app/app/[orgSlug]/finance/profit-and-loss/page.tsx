import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { buttonVariants } from "@/components/ui/button";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { LinkTabs } from "@/components/ui/link-tabs";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import { REPORT_FORMATS } from "@/lib/report-file/model";
import { cn } from "@/lib/utils";
import { CloseMonth } from "@/modules/finance/components/close-month";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { ProfitLossTable, type Before } from "@/modules/finance/components/profit-loss-table";
import { loadSetup, type FinanceRows } from "@/modules/finance/data";
import { addMonths, formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import {
  partFrom,
  PARTS,
  periodOf,
  placeFrom,
  spanFrom,
  type Part,
  type Span,
} from "@/modules/finance/profit-loss";
import { loadView } from "@/modules/finance/profit-loss-load";
import type { FinanceSetup } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.pl");
  return { title: t("title") };
}

type View = {
  ws: Workspace;
  setup: FinanceSetup;
  place: string | null;
  month: string;
  span: Span;
  part: Part | null;
  now: string;
};

/** Sales, costs and profit of a month or the year so far, for the whole business or one property. */
export default async function ProfitAndLossPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/profit-and-loss">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance");
  const base = `/app/${ws.organisation.slug}/finance/profit-and-loss`;
  const now = monthOf(londonToday());
  const gate = await financeGate(ws, "finance.view", { title: t("pl.title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const place = placeFrom(setup, sp.property, current?.id);
  if (place === undefined)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("pl.title")} description={t("pl.description")} />
        <FinanceTabs ws={ws} />
        <EmptyState title={t("noProperty")} />
      </div>
    );

  const closed = setup.closed_locations.find((l) => l.id === place)?.last_month;
  const last = closed && closed < now ? closed : now;
  const month = parseMonth(sp.month, last);
  const span = spanFrom(sp.view);
  const part = partFrom(sp.part);
  const query = (over: Record<string, string> = {}) =>
    new URLSearchParams({
      month: month.slice(0, 7),
      view: span,
      property: place ?? "all",
      ...(part ? { part } : {}),
      ...over,
    }).toString();
  // The parts of one property, and a closed one only while it is on show.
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
        title={t("pl.title")}
        description={t("pl.description")}
        actions={<Download href={`${base}/download?${query()}`} />}
      />
      <FinanceTabs ws={ws} />
      <div className="flex flex-col gap-4">
        <MonthBar
          month={month}
          last={last}
          href={(m) => `${base}?${query({ month: m.slice(0, 7) })}`}
          properties={choose ? properties : undefined}
          property={place ?? "all"}
          hidden={{
            month: month.slice(0, 7),
            view: span,
            ...(choose ? {} : { property: place ?? "all" }),
          }}
          part={{
            label: t("pl.partLabel"),
            value: part ?? "",
            options: [
              { value: "", label: t("pl.allParts") },
              ...PARTS.map((p) => ({ value: p, label: t(`areas.${p}`) })),
            ],
          }}
        />
        <LinkTabs
          label={t("pl.spanLabel")}
          tabs={(["month", "year"] as const).map((s) => ({
            href: `${base}?${query({ view: s })}`,
            label: t(`pl.${s}`),
            active: s === span,
          }))}
        />
      </div>
      <Suspense key={query()} fallback={<Skeleton className="h-[640px] rounded-(--radius-box)" />}>
        <Figures {...{ ws, setup, place, month, span, part, now }} />
      </Suspense>
      <FootNote />
    </div>
  );
}

async function Download({ href }: { href: string }) {
  const t = await getTranslations("reportsHub");
  const name = (await getTranslations("finance.pl"))("title");
  return (
    <details className="group relative print:hidden">
      <summary
        className={cn(
          buttonVariants(),
          "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        )}
      >
        {t("download")}
      </summary>
      <ul className="border-border bg-surface absolute top-full right-0 z-20 mt-1.5 min-w-44 rounded-(--radius-box) border p-1 shadow-lg max-lg:right-auto max-lg:left-0">
        {(["xlsx", "csv", "pdf"] as const satisfies readonly (typeof REPORT_FORMATS)[number][]).map(
          (f) => (
            <li key={f}>
              <a
                href={`${href}&format=${f}`}
                download
                aria-label={t("downloadAs", { name, format: t(`formats.${f}`) })}
                className="hover:bg-surface-muted flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-base"
              >
                {t(`formats.${f}`)}
                <span className="text-muted-foreground text-sm">.{f}</span>
              </a>
            </li>
          ),
        )}
      </ul>
    </details>
  );
}

async function Figures({ ws, setup, place, month, span, part, now }: View) {
  const t = await getTranslations("finance");
  const { from, to, before: year } = periodOf(month, span, setup.settings.year_start_month);
  const words = (a: string, b: string) =>
    a === b ? formatMonth(a) : t("pl.period", { from: formatMonth(a), to: formatMonth(b) });
  const loaded = await loadView(ws, setup, place, { from, to }, part);
  if (!loaded) return <Alert tone="warning">{t("busy")}</Alert>;
  const { data, view } = loaded;
  const period = words(from, to);
  if (data.rows.length === 0) return <EmptyState title={t("pl.empty", { period })} />;

  // Not waited for: the page shows this period first, and the year before arrives after it, or says that it did not.
  const before: Before = loadView(ws, setup, place, year, part).then(
    (x) => x?.view ?? null,
    () => null,
  );
  const table = {
    period,
    beforePeriod: words(year.from, year.to),
    before,
    several: from !== to,
  };
  const { notes, heldByBusiness } = view.statement;
  const about = [
    ...notes.map((n) => t(`notes.${n}`)),
    ...(heldByBusiness.length
      ? [
          t("pl.heldNote", {
            lines: heldByBusiness.map((l) => t(`lines.${l as "rent"}`)).join(", "),
          }),
        ]
      : []),
    ...(place && !part ? [t("pl.netElsewhere")] : []),
  ];
  const partName = part ? t(`areas.${part}`) : "";

  return (
    <>
      <div className="flex flex-col gap-3">
        {data.current ? null : <Alert tone="warning">{t("pl.stale")}</Alert>}
        <p className="text-muted-foreground text-sm">
          {[
            to === now && t("pl.openNow", { month: formatMonth(to) }),
            data.workedOutAt && t("pl.asOf", { when: formatDateTime(data.workedOutAt) }),
            t("pl.delay"),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>
      <ProfitLossTable
        id="profit-and-loss"
        tone="mauve"
        title={
          part
            ? t("pl.partTitle", { part: partName })
            : t(place ? "pl.tableTitleProperty" : "pl.tableTitle")
        }
        {...table}
        view={view}
        groups={view.sections.map((s) => ({
          key: s.key,
          // A part without such costs has only its profit there.
          heading: s.rows.some((r) => r.kind === "line") ? t(`pl.sections.${s.key}`) : undefined,
          rows: s.rows,
        }))}
      />
      {view.parts.length ? (
        <ProfitLossTable
          id="parts"
          tone="peach"
          title={t("pl.partsTitle")}
          description={t("pl.partsHint")}
          {...table}
          view={view}
          groups={[{ key: "parts", rows: view.parts }]}
        />
      ) : null}
      {about.length ? (
        <TintBox heading="h2" tone="cream" title={t("pl.notesTitle")}>
          <BoxBody>
            <ul className="flex max-w-4xl list-disc flex-col gap-1.5 pl-5">
              {about.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </BoxBody>
        </TintBox>
      ) : null}
      {part ? null : span === "month" ? (
        <Suspense fallback={<Skeleton className="h-40 rounded-(--radius-box)" />}>
          <CloseMonth ws={ws} setup={setup} data={data} month={month} now={now} />
        </Suspense>
      ) : (
        <ClosedMonths months={data.months} from={from} to={to} />
      )}
    </>
  );
}

/** How many months of the year so far have every place closed. */
async function ClosedMonths({
  months,
  from,
  to,
}: {
  months: FinanceRows["months"];
  from: string;
  to: string;
}) {
  const t = await getTranslations("finance.pl.close");
  const all = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) all.push(m);
  const closed = all.filter((m) => {
    const places = months.filter((p) => p.month === m);
    return places.length > 0 && places.every((p) => p.status === "locked");
  }).length;
  return (
    <TintBox heading="h2" tone="cream" title={t("titleYear")}>
      <BoxBody>
        <p>{t("yearCount", { closed, all: all.length })}</p>
      </BoxBody>
    </TintBox>
  );
}
