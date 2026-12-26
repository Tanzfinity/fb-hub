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
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { londonToday } from "@/core/time";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { loadMonthRows, loadSetup } from "@/modules/finance/data";
import { missingByProperty, type Fix, type MissingLine } from "@/modules/finance/missing";
import { formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { financeGate } from "@/modules/finance/open";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import { isPayLine, nextStep, setupSteps, type FinanceSetup } from "@/modules/finance/setup";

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
    { href: `${base}/sales`, title: "salesTitle", meta: "goSales" },
    { href: `${base}/costs`, title: "costsTitle", meta: "goCosts" },
    ...(manage ? [{ href: `${base}/setup`, title: "setUpTitle", meta: "goSetup" }] : []),
  ] as const;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <FinanceTabs ws={ws} />
      {setup.settings.set_up_at ? null : <SetupBox setup={setup} manage={manage} base={base} />}
      {setup.locations.length === 0 && !setup.whole_business ? (
        <EmptyState title={(await getTranslations("finance"))("noProperty")} />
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

/** Rent, rates and insurance are the same each month; other costs come as bills. */
const EVERY_MONTH = new Set(["rent", "business_rates", "insurance"]);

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
  const rows = await loadMonthRows(ws, setup, month);
  if (rows === null) return <Alert tone="warning">{tf("busy")}</Alert>;
  const missing = missingByProperty(rows);
  const words = formatMonth(month);
  const note =
    month === now ? <p className="text-muted-foreground text-sm">{t("openMonth")}</p> : null;
  if (missing.size === 0)
    return (
      <>
        <TintBox heading="h3" tone="peach" title={t("complete")}>
          <BoxBody>
            <p>{t("completeBody", { month: words })}</p>
          </BoxBody>
        </TintBox>
        {note}
      </>
    );

  const base = `/app/${ws.organisation.slug}`;
  const ym = month.slice(0, 7);
  const bills = can(ws, "finance.bills");
  const manage = can(ws, "finance.manage");
  /** Where the person closes the gap; none when it is not theirs to close. */
  const hrefOf = (place: string | null, m: MissingLine) => {
    const at = place ?? WHOLE_BUSINESS;
    if (m.fix === "sources")
      return manage && place ? `${base}/finance/setup?step=sources&property=${place}` : undefined;
    const records = RECORDS[m.fix];
    if (records)
      return records.modules.every((k) => ws.enabledModules.has(k)) && can(ws, records.permission)
        ? base + records.path
        : undefined;
    if (!bills) return undefined;
    if (m.fix === "sales") return `${base}/finance/sales?property=${at}&month=${ym}`;
    const tab = EVERY_MONTH.has(m.line) ? "monthly" : "bills";
    return `${base}/finance/costs?tab=${tab}&new=1&property=${at}&line=${m.line}&month=${ym}`;
  };
  const why = (m: MissingLine) => {
    if (m.status === "choose_source") return t("why.choose_source");
    if (m.fix === "sources") return t(isPayLine(m.line) ? "why.payConnect" : "why.connect");
    return t(`why.${m.fix}`);
  };
  const places = [
    ...(missing.has(null) ? [{ id: null, name: tf("wholeBusiness") }] : []),
    ...setup.locations,
  ];
  return (
    <>
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {places.map((place) => {
          const list = missing.get(place.id) ?? [];
          if (list.length === 0)
            return (
              <TintBox key={place.id} heading="h3" tone="peach" title={place.name}>
                <BoxBody>
                  <p>{t("completeWhere")}</p>
                </BoxBody>
              </TintBox>
            );
          return (
            <ListRows
              key={place.id}
              title={place.name}
              count={t("missingCount", { count: list.length })}
              tone="peach"
            >
              {list.map((m) => (
                <ListRow
                  key={m.line}
                  href={hrefOf(place.id, m)}
                  title={tf(`lines.${m.line}`)}
                  meta={why(m)}
                  fullTitle
                  status={{
                    label: t(`status.${m.status}`),
                    tone: m.status === "choose_source" ? "danger" : "neutral",
                  }}
                />
              ))}
            </ListRows>
          );
        })}
      </div>
      {note}
    </>
  );
}
