import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { OpenRow, OpenRows } from "@/components/ui/open-row";
import { PreviousNext } from "@/components/ui/previous-next";
import { TintBox } from "@/components/ui/tint-box";
import { can, getWorkspace } from "@/core/tenancy";
import { addDays, formatClock, formatDateTime } from "@/core/time";
import { loadDay, loadMonthOfDays } from "@/modules/finance/close-load";
import { CashSwitch } from "@/modules/finance/components/cash-switch";
import { Answer, type Headline } from "@/modules/finance/components/dash/headline";
import {
  OtherForm,
  ReasonsForm,
  ReportsForm,
  SalesForm,
} from "@/modules/finance/components/day-forms";
import {
  ChangedAlert,
  ChecksBox,
  DueTable,
  PaidOutBox,
  PaidTable,
  TillsBox,
} from "@/modules/finance/components/day-sheet";
import { HandInButton, ReopenButton, SignButtons } from "@/modules/finance/components/day-sign";
import { FootNote } from "@/modules/finance/components/month-bar";
import { MonthBox } from "@/modules/finance/components/month-of-days";
import { loadSetup } from "@/modules/finance/data";
import {
  cardDifferenceOf,
  cashDifferenceOf,
  checksOf,
  dayTotals,
  nextStep,
  summaryOf,
} from "@/modules/finance/day-close";
import { dayName, differenceWords, exact } from "@/modules/finance/day-words";
import { monthOf } from "@/modules/finance/months";
import { canCount, financeGate } from "@/modules/finance/open";
import type { Say } from "@/modules/finance/pl-words";
import { isDay } from "@/modules/finance/schemas";
import { billLines } from "@/modules/finance/setup";

export async function generateMetadata({
  params,
}: PageProps<"/app/[orgSlug]/finance/daily-close/[location]/[day]">): Promise<Metadata> {
  const { day } = await params;
  const t = await getTranslations("finance.close.day");
  return { title: isDay(day) ? `${t("title")}, ${dayName(day)}` : t("title") };
}

/** One day of one property: what it should add up to, how it was paid, the tills, and the one thing that comes next. */
export default async function DayPage({
  params,
}: PageProps<"/app/[orgSlug]/finance/daily-close/[location]/[day]">) {
  const { orgSlug, location, day } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = (await getTranslations("finance.close.day")) as unknown as Say;
  const slug = ws.organisation.slug;
  const finance = `/app/${slug}/finance`;
  const base = `${finance}/daily-close`;
  if (!isDay(day) || !z.uuid().safeParse(location).success) notFound();
  const gate = await financeGate(ws, "finance.view", {
    title: t("title"),
    next: `${base}/${location}/${day}`,
  });
  if (gate) return gate;

  const [setup, record, monthOfDays] = await Promise.all([
    loadSetup(ws),
    loadDay(ws, location, day),
    loadMonthOfDays(ws, location, monthOf(day)),
  ]);
  const property = setup.locations.find((l) => l.id === location)?.name;
  if (!record || !monthOfDays || !property) notFound();

  const me = {
    enter: can(ws, "finance.bills"),
    sign: can(ws, "finance.close_day"),
    reopen: can(ws, "finance.manage"),
  };
  const { figures, status } = record;
  const totals = dayTotals(figures);
  const inUse = (record.closes && day <= record.today) || status === "closed";
  const step = nextStep(record, me);
  const summary = summaryOf(monthOfDays.days, record.today, {
    sign: me.sign,
    secondPerson: record.second_person,
  });
  const at = { orgSlug: slug, location, day, version: record.revision };
  const stops = checksOf(figures.stops);
  const editing = inUse && me.enter && status !== "closed" && !record.month_locked;

  const about = () => {
    const by = (name: string | null) => name ?? t("somebody");
    if (!inUse) return t("about.off", { property });
    if (status === "closed")
      return t(record.one_person ? "about.onePerson" : "about.closed", {
        property,
        name: by(record.signed_by),
        when: formatDateTime(record.signed_at),
      });
    if (status === "handed_in")
      return t(record.second_person ? "about.handedSecond" : "about.handed_in", {
        property,
        name: by(record.submitted_by),
        time: formatClock(record.submitted_at),
      });
    if (status === "reopened")
      return t("about.reopened", { property, name: by(record.reopened?.by ?? null) });
    if (record.shut !== null) return t("about.shut", { property });
    return t(`about.${status}`, { property });
  };
  const action = () => {
    switch (step) {
      case "fill":
        return (
          <Button asChild size="lg">
            <a href="#fill">{t("act.fill")}</a>
          </Button>
        );
      case "hand_in":
        return <HandInButton {...at} />;
      case "sign":
        return <SignButtons {...at} seen={record.seen ?? ""} mayReturn={status === "handed_in"} />;
      case "reopen":
        return <ReopenButton {...at} />;
      case "done":
        return me.reopen ? <ReopenButton {...at} /> : null;
      case "other_signs":
        return <p className="font-semibold">{t(`act.other_signs_${record.my_part}`)}</p>;
      case "unfinished":
      case "waits":
      case "locked":
        return <p className="font-semibold">{t(`act.${step}`)}</p>;
      default:
        return null;
    }
  };

  const counted = figures.tills.filter((x) => x.counted).length;
  const sold = figures.sales.filter((s) => s.at_till && s.net_pence);
  const off = totals.reportDifference;
  const headline: Headline[] = [
    {
      key: "sales",
      label: t("figures.sales"),
      value: totals.net === null ? t("notKnown") : exact(totals.net),
      note: sold.length
        ? t("figures.typed", {
            streams: sold.map((s) => t(`streams.${s.stream}`)).join(", "),
          })
        : undefined,
    },
    {
      key: "report",
      label: t("figures.report"),
      value: differenceWords(t, off),
      against:
        off === null
          ? { words: t("figures.waitsFor"), tone: "quiet" }
          : off === 0
            ? { words: t("figures.explained"), tone: "good" }
            : figures.reason
              ? { words: t("figures.reason"), tone: "quiet" }
              : { words: t("figures.noReason"), tone: "bad" },
    },
    {
      key: "cash",
      label: t("figures.cash"),
      value: differenceWords(t, totals.cashDifference),
      tone: totals.cashDifference ? "bad" : undefined,
      note: t("figures.tills", { n: counted }),
    },
    {
      key: "bank",
      label: t("figures.bank"),
      value: totals.toBank === null ? t("notKnown") : exact(totals.toBank),
      note: t("figures.bankNote"),
    },
  ];
  /** A part that still stops the day is open; the parts that are done are closed. */
  const part = (key: "sales" | "reports" | "other" | "reasons", todo: boolean) => ({
    id: `fill-${key}`,
    title: t(`fill.${key}`),
    meta: t(`fill.${key}Meta`),
    word: key === "other" ? undefined : t(todo ? "fill.todo" : "fill.done"),
    alert: todo,
    open: todo,
    phoneFit: true,
  });
  const form = { at, record };
  // Counting alone does not need typing here, so the reports are to do until each amount is in.
  const reportsTodo = stops.reports.some((s) => s.code !== "card_slip");
  const askReasons =
    stops.reasons.length > 0 ||
    figures.reason !== null ||
    Boolean(off) ||
    figures.tills.some((x) => x.reason || cashDifferenceOf(x) || cardDifferenceOf(x));

  // Whoever signs reads the day first; whoever fills it in starts with the boxes.
  const fill = editing ? (
    <TintBox
      id="fill"
      heading="h2"
      tone="cream"
      title={t("fill.title")}
      description={t("fill.description")}
      className="scroll-mt-24"
    >
      {/* Another day starts the forms again; a saved part keeps the others as they were typed. */}
      <OpenRows key={`${location}-${day}`}>
        <OpenRow {...part("sales", stops.sales.length > 0)}>
          <SalesForm {...form} />
        </OpenRow>
        <OpenRow {...part("other", false)}>
          <OtherForm {...form} />
        </OpenRow>
        {figures.tills.length || figures.payments.length ? (
          <OpenRow {...part("reports", reportsTodo)}>
            <ReportsForm {...form} />
          </OpenRow>
        ) : null}
        {askReasons ? (
          <OpenRow {...part("reasons", stops.reasons.length > 0)}>
            <ReasonsForm {...form} />
          </OpenRow>
        ) : null}
      </OpenRows>
    </TintBox>
  ) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={dayName(day)}
        description={about()}
        actions={inUse ? action() : undefined}
        visual={inUse ? <Answer figures={headline} /> : undefined}
      />
      <FinanceTabs ws={ws} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CashSwitch ws={ws} setup={setup} at="close" />
        <PreviousNext
          previous={{ href: `${base}/${location}/${addDays(day, -1)}`, label: t("previousDay") }}
          next={
            day < record.today
              ? { href: `${base}/${location}/${addDays(day, 1)}`, label: t("nextDay") }
              : null
          }
        />
      </div>
      {record.sent_back?.reason && status !== "closed" ? (
        <Alert tone="warning">
          {t("sentBack", {
            name: record.sent_back.by ?? t("somebody"),
            reason: record.sent_back.reason,
          })}
        </Alert>
      ) : null}
      {status === "reopened" && record.reopened?.reason ? (
        <Alert tone="info">
          {t("reopenedWhy", {
            name: record.reopened.by ?? t("somebody"),
            reason: record.reopened.reason,
          })}
        </Alert>
      ) : null}
      <ChangedAlert record={record} reopen={me.reopen} />
      <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          {status === "handed_in" ? null : fill}
          {inUse ? (
            <>
              <DueTable record={record} totals={totals} />
              <PaidTable record={record} totals={totals} />
            </>
          ) : null}
          {status === "handed_in" ? fill : null}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {inUse ? (
            <>
              <TillsBox
                record={record}
                count={
                  canCount(ws) && status !== "closed" && !record.month_locked
                    ? `${finance}/count${day === record.today ? "" : `?day=${day}`}`
                    : undefined
                }
              />
              <PaidOutBox
                record={record}
                orgSlug={slug}
                lines={me.enter ? billLines(setup).filter((l) => l.section !== "wages") : null}
              />
              {status === "closed" ? null : <ChecksBox record={record} sign={me.sign} />}
            </>
          ) : null}
          <MonthBox
            summary={summary}
            month={monthOf(day)}
            href={`${base}?month=${day.slice(0, 7)}&property=${location}`}
          />
          {record.versions.length ? (
            <TintBox heading="h2" tone="mauve" title={t("versions.title")}>
              <ul className="divide-border border-border divide-y border-t">
                {record.versions.map((v) => (
                  <li key={v.version} className="px-5 py-3">
                    <p className="font-semibold">
                      {t("versions.line", {
                        n: v.version,
                        name: v.signed_by ?? t("somebody"),
                        when: formatDateTime(v.signed_at),
                      })}
                    </p>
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
          ) : null}
        </div>
      </div>
      <FootNote />
    </div>
  );
}
