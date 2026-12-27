import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import { ActionRow, BoxBody, OpenRows } from "@/components/ui/open-row";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { CashSwitch } from "@/modules/finance/components/cash-switch";
import { Answer } from "@/modules/finance/components/dash/headline";
import { DownloadMenu } from "@/modules/finance/components/download-menu";
import { FigureTable } from "@/modules/finance/components/figure-table";
import { HeldForm } from "@/modules/finance/components/held-form";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { loadSetup } from "@/modules/finance/data";
import { exact } from "@/modules/finance/day-words";
import { loadHeld } from "@/modules/finance/held-load";
import {
  dayRows,
  heldAnswer,
  heldColumns,
  heldFigures,
  heldRows,
  heldTrust,
  keptRows,
  ranOutRows,
  sameAsCash,
} from "@/modules/finance/money-held";
import { formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { placeFrom } from "@/modules/finance/profit-loss";
import type { FinanceSetup } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.held");
  return { title: t("title") };
}

type View = { ws: Workspace; setup: FinanceSetup; t: Say; place: string | null; month: string };

/** Money that the business holds for others: deposits, vouchers and tips, and what happened to it in a month. */
export default async function MoneyHeldPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/money-held">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = (await getTranslations("finance")) as unknown as Say;
  const base = `/app/${ws.organisation.slug}/finance/money-held`;
  const gate = await financeGate(ws, "finance.view", { title: t("held.title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const place = placeFrom(setup, sp.property, current?.id);
  const switcher = <CashSwitch ws={ws} setup={setup} at="held" />;
  if (place === undefined)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("held.title")} description={t("held.description")} />
        <FinanceTabs ws={ws} />
        <div>{switcher}</div>
        <EmptyState title={t("noProperty")} />
      </div>
    );
  const now = monthOf(londonToday());
  const month = parseMonth(sp.month, now);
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
  const view: View = { ws, setup, t, place, month };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("held.title")}
        description={t("held.description")}
        actions={<DownloadMenu name={t("held.title")} href={`${base}/download?${query()}`} />}
        visual={
          <div className="flex flex-col gap-4">
            <MonthBar
              month={month}
              last={now}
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
      <div>{switcher}</div>
      <Suspense key={query()} fallback={<Skeleton className="h-[560px] rounded-(--radius-box)" />}>
        <Held {...view} />
      </Suspense>
      <FootNote />
    </div>
  );
}

async function Head({ ws, t, place, month }: View) {
  const held = await loadHeld(ws, place, month);
  return <Answer {...heldAnswer(t, held)} figures={heldFigures(t, held)} />;
}

async function Held({ ws, setup, t, place, month }: View) {
  const held = await loadHeld(ws, place, month);
  const columns = heldColumns(t);
  const ran = ranOutRows(t, held);
  const kept = keptRows(t, held);
  const days = dayRows(t, held);
  // Who holds it: the property on show, or the only one there is.
  const own =
    setup.locations.find((l) => l.id === place) ??
    (place === null && setup.locations.length === 1 ? setup.locations[0] : undefined);
  const typed = own && (place ? held : await loadHeld(ws, own.id, month)).typed;
  const mayType = can(ws, "finance.bills");
  // Where somebody can say what happened: a deposit in Events, a price in Spa.
  const doors: Record<string, { to: string; name: string }[]> = {
    ...(can(ws, "events.invoices") && {
      no_sale: held.to_answer.map((i) => ({
        to: `events/invoices/${i.id}`,
        name: t("held.trust.open.no_sale", { amount: exact(i.pence) }),
      })),
    }),
    ...(can(ws, "spa.manage") && {
      unpriced: [{ to: "spa/vouchers?price=missing", name: t("held.trust.open.unpriced") }],
    }),
  };
  return (
    <>
      <TintBox heading="h2" tone="peach" title={t("held.how")} count={t("held.withVat")}>
        <FigureTable
          label={t("held.how")}
          level
          more
          columns={[t("held.name"), ...columns]}
          rows={heldRows(t, held).map((r) => ({
            key: r.key,
            name: r.name,
            strong: r.strong,
            note: r.note,
            cells: r.cells.map((c, i) => ({
              value: c.value,
              tone: c.quiet ? ("quiet" as const) : undefined,
              unit: i === 0 && !c.quiet ? columns[0].toLowerCase() : undefined,
            })),
          }))}
        />
        <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm">
          {t("held.moves")}
        </p>
      </TintBox>
      <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          {mayType && own && typed ? (
            <TintBox id="write-down" heading="h2" tone="cream" title={t("held.type.title")}>
              <BoxBody>
                <p className="max-w-3xl">
                  {t("held.type.about", { day: formatDate(held.on_day) })}
                </p>
                <HeldForm
                  key={`${own.id} ${held.on_day} ${JSON.stringify(typed)}`}
                  orgSlug={ws.organisation.slug}
                  location={own.id}
                  on={held.on_day}
                  typed={typed}
                />
              </BoxBody>
            </TintBox>
          ) : mayType && !place && setup.locations.length ? (
            <p className="text-muted-foreground text-sm">{t("held.choose")}</p>
          ) : null}
          <TintBox heading="h2" tone="peach" title={t("held.ranOut.title")}>
            <BoxBody>
              <p className="max-w-3xl">{t("held.ranOut.about")}</p>
              {ran.length ? null : <p>{t("held.ranOut.none", { month: formatMonth(month) })}</p>}
            </BoxBody>
            {ran.length ? (
              <OpenRows>
                {ran.map((r) => (
                  <ActionRow key={r.key} title={r.title} meta={r.meta} word={r.word} phoneFit />
                ))}
              </OpenRows>
            ) : null}
          </TintBox>
          <TintBox heading="h2" tone="cream" title={t("held.kept.title")}>
            <BoxBody>
              <p className="max-w-3xl">{t("held.kept.about")}</p>
              {kept.length ? null : <p>{t("held.kept.none", { month: formatMonth(month) })}</p>}
            </BoxBody>
            {kept.length ? (
              <OpenRows>
                {kept.map((r) => (
                  <ActionRow key={r.key} title={r.title} word={r.word} phoneFit />
                ))}
              </OpenRows>
            ) : null}
          </TintBox>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <TintBox heading="h2" tone="mauve" title={t("held.trust.title")}>
            <OpenRows>
              {heldTrust(t, held, sameAsCash(setup, place, held)).map((r) => (
                <ActionRow
                  key={r.key}
                  title={r.title}
                  meta={r.meta}
                  word={<Badge tone={r.good ? "success" : "accent"}>{r.word}</Badge>}
                  phoneFit
                >
                  {(doors[r.key] ?? []).map((d) => (
                    <Link
                      key={d.to}
                      href={`/app/${ws.organisation.slug}/${d.to}`}
                      className="text-accent-text inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                    >
                      {d.name}
                    </Link>
                  ))}
                </ActionRow>
              ))}
            </OpenRows>
          </TintBox>
          {days.length ? (
            <TintBox heading="h2" tone="cream" title={t("held.days.title")}>
              <BoxBody>
                <p>{t("held.days.about")}</p>
              </BoxBody>
              <OpenRows>
                {days.map((r) => (
                  <ActionRow key={r.key} title={r.title} word={r.word} phoneFit />
                ))}
              </OpenRows>
            </TintBox>
          ) : null}
        </div>
      </div>
    </>
  );
}
