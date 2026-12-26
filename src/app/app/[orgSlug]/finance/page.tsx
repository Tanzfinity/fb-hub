import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { ModuleKey } from "@/core/modules";
import type { PermissionKey } from "@/core/permissions";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, londonToday } from "@/core/time";
import { AddProperty } from "@/modules/finance/components/add-property";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { loadMonth, loadSetup } from "@/modules/finance/data";
import {
  BESIDE_ACCOUNTS,
  daysToAsk,
  missingByProperty,
  reasonFor,
  unanswered,
  usesAccounts,
  type Fix,
  type MissingLine,
} from "@/modules/finance/missing";
import { formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import {
  isPayLine,
  lineStateAt,
  locationsIn,
  nextStep,
  setupSteps,
  type FinanceSetup,
} from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.start");
  return { title: t("title") };
}

/** The start of Finance: how far the set-up is, what a month still needs, and where to go. No figures. */
export default async function FinancePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.start");
  const base = `/app/${ws.organisation.slug}/finance`;
  const today = londonToday();
  const month = parseMonth(sp.month, today);
  const gate = await financeGate(ws, "finance.view", { title: t("title"), next: base });
  if (gate) return gate;

  const setup = await loadSetup(ws);
  const manage = can(ws, "finance.manage");
  const links = [
    { href: `${base}/profit-and-loss`, title: "profitTitle", meta: "goProfit" },
    { href: `${base}/sales`, title: "salesTitle", meta: "goSales" },
    { href: `${base}/costs`, title: "costsTitle", meta: "goCosts" },
    { href: `${base}/import`, title: "accountsTitle", meta: "goAccounts" },
    ...(manage ? [{ href: `${base}/setup`, title: "setUpTitle", meta: "goSetup" }] : []),
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <FinanceTabs ws={ws} />
      {setup.settings.set_up_at ? null : <SetupBox setup={setup} manage={manage} base={base} />}
      {setup.locations.length + setup.closed_locations.length === 0 ? (
        setup.whole_business ? (
          <AddProperty ws={ws} />
        ) : (
          <EmptyState title={(await getTranslations("finance"))("noProperty")} />
        )
      ) : (
        <section
          aria-label={t("missingTitle", { month: formatMonth(month) })}
          className="flex flex-col gap-4"
        >
          <MonthBar
            title={t("missingTitle", { month: formatMonth(month) })}
            month={month}
            last={monthOf(today)}
            href={(m) => `${base}?month=${m.slice(0, 7)}`}
          />
          <Suspense key={month} fallback={<Skeleton className="h-60 rounded-(--radius-box)" />}>
            <Missing ws={ws} setup={setup} month={month} now={monthOf(today)} />
          </Suspense>
        </section>
      )}
      <ListRows title={t("goTitle")} tone="cream">
        {links.map((l) => (
          <ListRow key={l.href} href={l.href} title={t(l.title)} meta={t(l.meta)} fullTitle />
        ))}
      </ListRows>
      <FootNote />
    </div>
  );
}

async function SetupBox({
  setup,
  manage,
  base,
}: {
  setup: FinanceSetup;
  manage: boolean;
  base: string;
}) {
  const t = await getTranslations("finance.start");
  // Only someone who covers the whole business can answer every question.
  if (!manage || !setup.whole_business) return <Alert tone="info">{t("setUpWaiting")}</Alert>;
  const steps = setupSteps(setup);
  const done = steps.filter((s) => setup.settings.steps_done.includes(s)).length;
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("setUpTitle")}
      count={t("setUpCount", { done, total: steps.length })}
    >
      <BoxBody className="sm:flex-row sm:items-center sm:justify-between">
        <p>{t("setUpBody")}</p>
        <Button asChild className="shrink-0 self-start sm:self-center">
          <Link href={`${base}/setup?step=${nextStep(setup) ?? steps[0]}`}>
            {t(done ? "setUpContinue" : "setUpStart")}
          </Link>
        </Button>
      </BoxBody>
    </TintBox>
  );
}

/** The same each month, so they are entered once and repeat; other costs come as bills. */
const EVERY_MONTH = new Set([
  "rent",
  "business_rates",
  "insurance",
  "depreciation",
  "interest_paid",
]);
/** Days named in one line; the rest are counted. */
const DAYS_NAMED = 5;

/** The page where records without an amount are corrected, and what it takes to open it. */
const RECORDS: Partial<
  Record<Fix, { path: string; modules: ModuleKey[]; permission: PermissionKey }>
> = {
  takings: { path: "/rota/takings", modules: ["rota"], permission: "takings.manage" },
  pay: { path: "/staff/pay", modules: ["staff", "hr_pay"], permission: "pay.manage" },
  events: { path: "/events", modules: ["events"], permission: "events.manage" },
  spa: { path: "/spa/bookings", modules: ["spa"], permission: "spa.manage" },
  stock: { path: "/stock/deliveries", modules: ["stock"], permission: "stock.manage" },
  maintenance: { path: "/maintenance", modules: ["maintenance"], permission: "maintenance.manage" },
};

async function Missing({
  ws,
  setup,
  month,
  now,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  month: string;
  now: string;
}) {
  const t = await getTranslations("finance.start");
  const tf = await getTranslations("finance");
  const loaded = await loadMonth(ws, setup, month);
  if (loaded === null) return <Alert tone="warning">{tf("busy")}</Alert>;
  const { rows, workedOutAt, current } = loaded;
  // With accounts of the whole business the properties' own figures are not added, so nothing is asked of them.
  const whole = setup.whole_business && usesAccounts(rows, null);
  const all = locationsIn(setup, month);
  const properties = whole ? [] : all;
  const missing = missingByProperty(
    whole ? rows.filter((r) => r.location_id === null) : rows,
    (place, line) =>
      lineStateAt(properties.find((l) => l.id === place)?.line_choices ?? [], line, month),
  );
  // Only the whole business can answer these. The others are told that they are not in their list.
  if (setup.whole_business) {
    const below = unanswered(
      whole ? rows.filter((r) => r.location_id === null) : rows,
      properties.map((l) => l.id),
    );
    if (below.length) missing.set(null, [...(missing.get(null) ?? []), ...below]);
  }
  const days = new Map(
    properties.map((l) => [l.id, daysToAsk(loaded.days.get(l.id) ?? [], missing.get(l.id))]),
  );
  const words = formatMonth(month);
  const when = workedOutAt ? formatDateTime(workedOutAt) : null;
  const stale = current ? null : (
    <Alert tone="warning" title={t("staleTitle")}>
      {when ? t("stale", { when }) : t("staleNever")}
    </Alert>
  );
  const note = (
    <p className="text-muted-foreground text-sm">
      {[month === now && t("openMonth"), current && when && t("asOf", { when })]
        .filter(Boolean)
        .join(" ")}
    </p>
  );
  const only = whole ? <p>{t("wholeAccounts", { month: words })}</p> : null;
  const complete = missing.size === 0 && [...days.values()].every((d) => d.length === 0);
  if (complete && current)
    return (
      <>
        <TintBox heading="h3" tone="peach" title={t("complete")}>
          <BoxBody>
            {only}
            <p>
              {t(setup.whole_business ? "completeBody" : "completeBodyProperty", { month: words })}
            </p>
          </BoxBody>
        </TintBox>
        {note}
      </>
    );

  const base = `/app/${ws.organisation.slug}`;
  const ym = month.slice(0, 7);
  const bills = can(ws, "finance.bills");
  const manage = can(ws, "finance.manage");
  const here = await getCurrentProperty(ws);
  /**
   * The pages of the other modules open at the property chosen at the top of the page and cannot be sent to another
   * one, so the list says which to choose. A closed property cannot be chosen there at all.
   */
  const canChoose = (place: string | null) => here.properties.some((p) => p.id === place);
  const chooseFirst = (place: string | null) =>
    place && here.current && here.current.id !== place && canChoose(place)
      ? t("choosePlace", {
          current: here.current.name,
          name: properties.find((l) => l.id === place)?.name ?? "",
        })
      : null;
  /** Where the person closes the gap; none when it is not theirs to close. */
  const hrefOf = (place: string | null, m: MissingLine) => {
    const at = place ?? WHOLE_BUSINESS;
    if (m.fix === "accounts") return `${base}/finance/import?property=${at}`;
    if (m.source === "accounts_and_business")
      return manage ? `${base}/finance/setup?step=costs&property=${at}` : undefined;
    if (m.source === BESIDE_ACCOUNTS)
      return manage && m.places?.length && (setup.sees_pay || !isPayLine(m.line))
        ? `${base}/finance/setup?step=costs&property=${m.places[0]}`
        : undefined;
    if (m.fix === "sources")
      return manage && place ? `${base}/finance/setup?step=sources&property=${place}` : undefined;
    const records = RECORDS[m.fix];
    if (records)
      return (m.fix === "pay" || canChoose(place)) &&
        records.modules.every((k) => ws.enabledModules.has(k)) &&
        can(ws, records.permission)
        ? base + records.path
        : undefined;
    if (m.fix === "below" && !bills && manage)
      return `${base}/finance/setup?step=costs&property=${m.places?.length === 1 ? m.places[0] : WHOLE_BUSINESS}`;
    if (!bills) return undefined;
    if (m.fix === "business") {
      const held = EVERY_MONTH.has(m.line) ? "monthly" : "bills";
      return setup.whole_business
        ? `${base}/finance/costs?tab=${held}&new=1&property=${WHOLE_BUSINESS}&line=${m.line}&month=${ym}`
        : undefined;
    }
    if (m.fix === "sales") return `${base}/finance/sales?property=${at}&month=${ym}`;
    const tab = EVERY_MONTH.has(m.line) ? "monthly" : "bills";
    return `${base}/finance/costs?tab=${tab}&new=1&property=${at}&line=${m.line}&month=${ym}`;
  };
  const why = (place: string | null, m: MissingLine) => {
    if (m.fix === "takings" && !canChoose(place)) return t("daysClosed");
    const names = properties.filter((l) => m.places?.includes(l.id)).map((l) => l.name);
    const words = t(
      `why.${reasonFor(m, {
        manage,
        whole: setup.whole_business,
        match: manage && setup.sees_pay,
        everywhere: place === null,
      })}`,
      {
        places: names.join(", "),
      },
    );
    const elsewhere = m.fix !== "pay" && RECORDS[m.fix] && hrefOf(place, m);
    return [words, elsewhere && chooseFirst(place)].filter(Boolean).join(" ");
  };
  /** The takings page opens by week. */
  const takingsHref = (place: string | null, day: string) => {
    const page = RECORDS.takings!;
    if (
      !canChoose(place) ||
      !page.modules.every((k) => ws.enabledModules.has(k)) ||
      !can(ws, page.permission)
    )
      return;
    const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    return `${base}${page.path}?week=${addDays(day, -weekday)}`;
  };
  const dayWords = (place: string | null, list: string[]) => {
    const named = list.slice(0, DAYS_NAMED).map(formatDate).join(", ");
    const days = t("daysMeta", {
      count: list.length,
      days:
        list.length > DAYS_NAMED
          ? t("daysMore", { days: named, count: list.length - DAYS_NAMED })
          : named,
    });
    const next = canChoose(place) ? t("daysEnter") : t("daysClosed");
    return [days, next, takingsHref(place, list[0]) && chooseFirst(place)]
      .filter(Boolean)
      .join(" ");
  };
  const places = [
    ...(missing.has(null) ? [{ id: null, name: tf("wholeBusiness") }] : []),
    ...properties,
  ];
  return (
    <>
      {stale}
      {only}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {places.map((place) => {
          const list = missing.get(place.id) ?? [];
          const gaps = (place.id && days.get(place.id)) || [];
          if (list.length + gaps.length === 0)
            return (
              <TintBox key={place.id} heading="h3" tone="peach" title={place.name}>
                <BoxBody>
                  <p>{t(current ? "completeWhere" : "noneMissing")}</p>
                </BoxBody>
              </TintBox>
            );
          return (
            <ListRows
              key={place.id}
              title={place.name}
              count={t("missingCount", { count: list.length + (gaps.length ? 1 : 0) })}
              tone="peach"
            >
              {list.map((m) => (
                <ListRow
                  key={m.line}
                  href={hrefOf(place.id, m)}
                  title={tf(`lines.${m.line}`)}
                  meta={why(place.id, m)}
                  fullTitle
                  status={{
                    label: t(`status.${m.status}`),
                    tone: m.status === "choose_source" ? "danger" : "neutral",
                  }}
                />
              ))}
              {gaps.length ? (
                <ListRow
                  href={takingsHref(place.id, gaps[0])}
                  title={t("days")}
                  meta={dayWords(place.id, gaps)}
                  fullTitle
                  status={{ label: t("status.missing"), tone: "neutral" }}
                />
              ) : null}
            </ListRows>
          );
        })}
      </div>
      {note}
    </>
  );
}
