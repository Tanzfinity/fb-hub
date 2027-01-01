import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace } from "@/core/tenancy";
import { formatDate, londonToday } from "@/core/time";
import { loadCloseSetup, loadMonthOfDays, loadUnsigned } from "@/modules/finance/close-load";
import { CashSwitch } from "@/modules/finance/components/cash-switch";
import { Answer, type Headline } from "@/modules/finance/components/dash/headline";
import { EarlierDays } from "@/modules/finance/components/earlier-days";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { BankBox, MonthOfDaysList } from "@/modules/finance/components/month-of-days";
import { loadSetup } from "@/modules/finance/data";
import { summaryOf } from "@/modules/finance/day-close";
import { differenceWords, exact, shortDay } from "@/modules/finance/day-words";
import { monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { locationsFor } from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.close.month");
  return { title: t("title") };
}

/** The daily close of a property: its month as a list of days, one button for the next, and what is not banked. */
export default async function DailyClosePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/daily-close">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.close.month");
  const td = (await getTranslations("finance.close.day")) as unknown as Say;
  const tf = await getTranslations("finance");
  const slug = ws.organisation.slug;
  const finance = `/app/${slug}/finance`;
  const base = `${finance}/daily-close`;
  const gate = await financeGate(ws, "finance.view", { title: t("title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const places = locationsFor(setup, sp.property);
  const place =
    places.find((l) => l.id === sp.property) ??
    places.find((l) => l.id === current?.id) ??
    places[0];
  const today = londonToday();
  const month = parseMonth(sp.month, today);
  const data = place ? await loadMonthOfDays(ws, place.id, month) : null;
  const switcher = <CashSwitch ws={ws} setup={setup} at="close" />;
  if (!place || !data)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} description={t("description")} actions={switcher} />
        <FinanceTabs ws={ws} />
        <EmptyState title={tf("noProperty")} />
      </div>
    );

  const [{ settings }, unsigned] = await Promise.all([
    loadCloseSetup(ws, place.id),
    loadUnsigned(ws, place.id, month),
  ]);
  const earlier = unsigned?.[0]?.total ?? 0;
  const summary = summaryOf(data.days, data.today, {
    sign: can(ws, "finance.close_day"),
    secondPerson: settings.second_person,
  });
  const { next } = summary;
  const figures: Headline[] = [
    {
      key: "closed",
      label: t("figures.closed"),
      value: t("figures.of", { closed: summary.closed, of: summary.of }),
      against: summary.changed.length
        ? { words: t("figures.changed", { n: summary.changed.length }), tone: "bad" }
        : undefined,
    },
    {
      key: "sign",
      label: t("figures.toSign"),
      value: String(summary.toSign.length),
      // Otherwise "0" on the 1st says that all is done, while the last day of the month before is not signed.
      against: earlier
        ? { words: t("figures.earlier", { n: earlier }), tone: "bad" as const }
        : undefined,
    },
    {
      key: "cash",
      label: t("figures.cash"),
      value:
        summary.cashDifference === null
          ? t("figures.none")
          : differenceWords(td, summary.cashDifference),
      tone: summary.cashDifference ? "bad" : undefined,
      note: summary.cashDifference === null ? undefined : t("figures.cashNote"),
    },
    {
      key: "bank",
      label: t("figures.bank"),
      value: exact(data.not_banked_pence),
      note: t("figures.bankNote"),
    },
  ];
  const off = data.from_day === null && !data.days.length;
  const manage = can(ws, "finance.manage");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          next && !off && !data.locked ? (
            <Button asChild size="lg">
              <Link href={`${base}/${place.id}/${next.day}`}>
                {t(`next.${next.step}`, { day: shortDay(next.day) })}
              </Link>
            </Button>
          ) : undefined
        }
        visual={
          <div className="flex flex-col gap-4">
            <MonthBar
              month={month}
              last={monthOf(today)}
              href={(m) => `${base}?month=${m.slice(0, 7)}&property=${place.id}`}
              properties={places.map((l) => ({ value: l.id, label: l.name }))}
              property={place.id}
              hidden={{ month: month.slice(0, 7) }}
            />
            {off || !data.days.length ? null : <Answer figures={figures} />}
          </div>
        }
      />
      <FinanceTabs ws={ws} />
      <div>{switcher}</div>
      <EarlierDays ws={ws} location={place.id} month={month} base={base} />
      {off ? (
        <EmptyState
          title={t("offTitle", { property: place.name })}
          body={t(manage ? "offBody" : "offAsk")}
          action={
            manage ? (
              <Button asChild>
                <Link href={`${finance}/setup/daily-close?property=${place.id}`}>
                  {t("offButton")}
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : data.days.length ? (
        <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:items-start">
          <MonthOfDaysList data={data} summary={summary} base={`${base}/${place.id}`} />
          <BankBox
            data={data}
            enter={can(ws, "finance.bills")}
            orgSlug={slug}
            location={place.id}
          />
        </div>
      ) : (
        <Alert tone="info">{t("before", { day: formatDate(data.from_day) })}</Alert>
      )}
      <FootNote />
    </div>
  );
}
