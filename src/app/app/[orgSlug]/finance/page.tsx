import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { WeekSteps } from "@/components/ui/date-steps";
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
import { AccountsFrom } from "@/modules/finance/components/accounts-from";
import { AddProperty } from "@/modules/finance/components/add-property";
import { NothingSpentForm } from "@/modules/finance/components/nothing-spent-form";
import { EarlierDaysByProperty } from "@/modules/finance/components/earlier-days";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { BusinessView } from "@/modules/finance/components/dash/business-view";
import { MonthHead } from "@/modules/finance/components/dash/head";
import { MonthView } from "@/modules/finance/components/dash/month-view";
import { firstView, viewsFor, type ViewAccess } from "@/modules/finance/views";
import { mondayOf } from "../_dashboard/data";
import { gates } from "../_dashboard/gates";
import { Ahead } from "./_week/ahead";
import { ViewSwitch } from "@/modules/finance/components/dash/view-switch";
import { WeekHead, WeekView } from "./_week/week-view";
import { WorkHead, WorkView } from "./_work/work-view";
import { loadMonth, loadSetup } from "@/modules/finance/data";
import {
  BESIDE_ACCOUNTS,
  canBeNothing,
  isBudgeted,
  reasonFor,
  type Fix,
  type MissingLine,
} from "@/modules/finance/missing";
import { isBelowEbitda, type LineKey } from "@/modules/finance/statement";
import { addMonths, formatMonth, monthOf, parseMonth } from "@/modules/finance/months";
import { gapsOf, monthGaps } from "@/modules/finance/month-gaps";
import { financeGate } from "@/modules/finance/open";
import { placeFrom } from "@/modules/finance/profit-loss";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import {
  isPayLine,
  locationsIn,
  nextStep,
  setupSteps,
  type FinanceSetup,
} from "@/modules/finance/setup";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.start");
  return { title: t("title") };
}

const isDay = (v: string) => {
  if (!/^20\d\d-/.test(v)) return false;
  const at = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === v;
};

/** The first screen of Finance: the month of a property, its week, or all properties, each with one answer at the top. */
export default async function FinancePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.start");
  const tf = await getTranslations("finance");
  const base = `/app/${ws.organisation.slug}/finance`;
  const today = londonToday();
  const month = parseMonth(sp.month, today);
  const gate = await financeGate(ws, "finance.view", { title: t("title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const manage = can(ws, "finance.manage");
  const here = locationsIn(setup, month);
  const access: ViewAccess = {
    whole: setup.whole_business,
    properties: setup.locations.length,
    bills: can(ws, "finance.bills"),
    budget: can(ws, "finance.budget"),
    approveBudget: can(ws, "finance.approve_budget"),
    manage,
    week: gates.labour(ws)
      ? "answer"
      : (["rota", "pms", "housekeeping", "stock", "events"] as const).some((m) =>
            ws.enabledModules.has(m),
          )
        ? "some"
        : null,
  };
  const views = viewsFor(access);
  const view =
    views.find((v) => v === sp.view) ??
    // An address with a property is about that property, as before.
    (typeof sp.property === "string"
      ? "month"
      : firstView(access, setup.settings.first_views[ws.role.id]));
  const own = (here.find((l) => l.id === current?.id) ?? here[0])?.id;
  const asked = placeFrom(setup, sp.property, current?.id);
  const place: string | null | undefined =
    view === "business" || view === "work"
      ? null
      : view === "week"
        ? (here.find((l) => l.id === sp.property)?.id ?? own)
        : sp.property === undefined && here.length > 1
          ? own
          : // A closed property is only in the months that it was open.
            asked && !here.some((l) => l.id === asked)
            ? undefined
            : asked;
  const properties = [
    ...(setup.whole_business && view === "month"
      ? [{ value: "all", label: tf("allProperties") }]
      : []),
    ...here.map((l) => ({ value: l.id, label: l.name })),
  ];
  // With one property the whole business is that property and what the business itself pays.
  const at = place ?? (here.length === 1 ? own : undefined);
  // The pages of the other parts of Taventra open at the property chosen at the top, so from here they would show that one.
  const elsewhere =
    at && current && current.id !== at ? (here.find((l) => l.id === at)?.name ?? null) : null;
  const now = monthOf(today);
  const ym = month.slice(0, 7);
  // The week that can still be changed: the next one, or from Monday to Wednesday this one too, by its buttons.
  const nextMonday = addDays(mondayOf(today), 7);
  const monday = typeof sp.week === "string" && isDay(sp.week) ? mondayOf(sp.week) : nextMonday;
  const nothing = setup.locations.length + setup.closed_locations.length === 0;
  const key = `${view} ${month} ${place} ${monday}`;
  const shown = !nothing && place !== undefined;
  const steady = <Skeleton className="h-44 rounded-(--radius-box)" />;
  const stillNeeded = (
    <section aria-labelledby="missing" className="flex flex-col gap-4">
      <h2 id="missing" className="scroll-mt-24 text-xl font-bold">
        {t("missingTitle", { month: formatMonth(month) })}
      </h2>
      <Suspense
        key={`${month} ${place}`}
        fallback={<Skeleton className="h-60 rounded-(--radius-box)" />}
      >
        <Missing ws={ws} setup={setup} place={place ?? null} month={month} now={now} />
      </Suspense>
    </section>
  );

  return (
    <div className="flex flex-col gap-6">
      {/* The answer stands on the colour of the header, from edge to edge. */}
      <div className="bg-header -mx-4 -mt-4 px-4 pt-4 pb-6 sm:-mx-8 sm:px-8 md:-mt-[26px] md:pt-[26px]">
        <PageHeader
          title={t("title")}
          actions={
            nothing ? undefined : (
              <ViewSwitch
                label={tf("dash.views.label")}
                views={views.map((v) => ({
                  href:
                    v === "business" || v === "work"
                      ? `${base}?view=${v}&month=${ym}`
                      : `${base}?view=${v}${v === "month" ? `&month=${ym}` : ""}${place && here.length > 1 ? `&property=${place}` : ""}`,
                  label: tf(`dash.views.${v}`),
                  active: v === view,
                }))}
              />
            )
          }
          visual={
            nothing ? undefined : (
              <div className="flex flex-col gap-4">
                {view === "week" ? (
                  <MonthBar
                    steps={
                      <WeekSteps
                        as="h2"
                        monday={monday}
                        thisMonday={mondayOf(today)}
                        href={(w) => `${base}?view=week&week=${w}&property=${place}`}
                      >
                        {tf("dash.week.title", { day: formatDate(monday) })}
                      </WeekSteps>
                    }
                    properties={properties}
                    property={place ?? undefined}
                    hidden={{ view, week: monday }}
                  />
                ) : (
                  <MonthBar
                    month={month}
                    last={now}
                    href={(m) =>
                      `${base}?view=${view}&month=${m.slice(0, 7)}${view === "month" ? `&property=${place ?? "all"}` : ""}`
                    }
                    properties={view === "month" && here.length > 1 ? properties : undefined}
                    property={place ?? "all"}
                    hidden={{ view, month: ym }}
                  />
                )}
                {shown ? (
                  <Suspense key={key} fallback={steady}>
                    {view === "week" ? (
                      <WeekHead {...{ ws, monday, today, elsewhere }} place={place!} />
                    ) : view === "work" ? (
                      <WorkHead {...{ ws, setup, month, now, base }} />
                    ) : (
                      <MonthHead
                        {...{ ws, setup, place, month, now, base }}
                        business={view === "business"}
                      />
                    )}
                  </Suspense>
                ) : null}
              </div>
            )
          }
        />
      </div>
      <FinanceTabs ws={ws} />
      {setup.settings.set_up_at ? null : <SetupBox setup={setup} manage={manage} base={base} />}
      {nothing ? null : (
        // What has to be done lists the days of the month on the screen itself.
        <Suspense key={view === "work" ? month : now} fallback={null}>
          <EarlierDaysByProperty
            {...{ ws, base }}
            month={view === "work" ? month : now}
            all={view === "work"}
            named={setup.locations.length > 1}
          />
        </Suspense>
      )}
      {nothing ? (
        setup.whole_business ? (
          <AddProperty ws={ws} />
        ) : (
          <EmptyState title={tf("noProperty")} />
        )
      ) : (
        <>
          {view === "work" ? stillNeeded : null}
          {shown ? (
            <Suspense
              key={key}
              fallback={<Skeleton className="h-[560px] rounded-(--radius-box)" />}
            >
              {view === "week" ? (
                <WeekView
                  {...{ ws, monday, today, elsewhere }}
                  place={place!}
                  from={setup.settings.needs_you_from_pence}
                />
              ) : view === "work" ? (
                <WorkView {...{ ws, setup, month, now, base }} />
              ) : view === "business" ? (
                <BusinessView {...{ ws, setup, place: null, month, now, base }} />
              ) : (
                <MonthView
                  {...{ ws, setup, place, month, now, base }}
                  ahead={
                    at && month === now ? (
                      <Suspense fallback={<Skeleton className="h-60 rounded-(--radius-box)" />}>
                        <Ahead
                          {...{ ws, today, elsewhere }}
                          place={at}
                          recorded={setup.settings.payments_from !== null}
                        />
                      </Suspense>
                    ) : undefined
                  }
                />
              )}
            </Suspense>
          ) : (
            <Alert tone="info">{tf("dash.closedThen", { month: formatMonth(month) })}</Alert>
          )}
          {shown && (view === "month" || view === "business") ? (
            <Suspense key={`from ${month} ${place}`} fallback={null}>
              <AccountsFrom
                ws={ws}
                place={place ?? null}
                from={month}
                to={month}
                also={[{ from: addMonths(month, -12), to: addMonths(month, -1) }]}
              />
            </Suspense>
          ) : null}
          {view === "week" || view === "work" ? null : stillNeeded}
        </>
      )}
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
  place: only,
  month,
  now,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  /** null: the whole business. */
  place: string | null;
  month: string;
  now: string;
}) {
  const t = await getTranslations("finance.start");
  const tf = await getTranslations("finance");
  const loaded = await loadMonth(ws, setup, month);
  if (loaded === null) return <Alert tone="warning">{tf("busy")}</Alert>;
  const { workedOutAt, current } = loaded;
  const { whole, properties, missing, days, complete } = gapsOf(
    monthGaps(setup, loaded, month),
    only,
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
  const bills = can(ws, "finance.bills");
  /** Typed here by this person: pay by somebody who can see it, and what stands below EBITDA for the whole business. */
  const mayEnter = (line: LineKey) =>
    bills &&
    (line === "agency" || !isPayLine(line) || setup.sees_pay) &&
    (!isBelowEbitda(line) || setup.whole_business);
  const said = loaded.rows
    .filter((r) => r.source === "nothing_spent" && (only === null || r.location_id === only))
    .map((r) => ({
      place: r.location_id,
      line: r.line as LineKey,
      name: properties.find((l) => l.id === r.location_id)?.name ?? tf("wholeBusiness"),
    }));
  const nothing = said.length ? (
    <ListRows title={t("nothingTitle")} count={said.length} tone="cream">
      {said.map((s) => (
        <li key={`${s.place} ${s.line}`}>
          <ListRow title={tf(`lines.${s.line}`)} meta={s.name} fullTitle />
          {mayEnter(s.line) && !loaded.closed.includes(s.place) ? (
            <div className="px-5 pb-3">
              <NothingSpentForm
                undo
                orgSlug={ws.organisation.slug}
                place={s.place ?? WHOLE_BUSINESS}
                month={month}
                line={s.line}
              />
            </div>
          ) : null}
        </li>
      ))}
    </ListRows>
  ) : null;
  const accounts = whole ? <p>{t("wholeAccounts", { month: words })}</p> : null;
  // Only that something changed, never what or by how much: it can be pay.
  const late = loaded.changed.filter((id) => only === null || id === only);
  const changed = late.length ? (
    <p className="text-muted-foreground text-sm">
      {t("changedSince", {
        month: words,
        places: late
          .map((id) =>
            id === null ? tf("wholeBusiness") : properties.find((l) => l.id === id)?.name,
          )
          .filter(Boolean)
          .join(", "),
      })}
    </p>
  ) : null;
  const shut = (
    only === null
      ? [...(setup.whole_business ? [null] : []), ...properties.map((l) => l.id)]
      : [only]
  ).every((id) => loaded.closed.includes(id));
  if (complete && current)
    return (
      <>
        <TintBox heading="h3" tone="peach" title={t("complete")}>
          <BoxBody>
            {accounts}
            <p>
              {t(
                shut
                  ? "closedWhere"
                  : setup.whole_business && only === null
                    ? "completeBody"
                    : "completeBodyProperty",
                { month: words },
              )}
            </p>
          </BoxBody>
        </TintBox>
        {changed}
        {nothing}
        {note}
      </>
    );

  const base = `/app/${ws.organisation.slug}`;
  const ym = month.slice(0, 7);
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
    if (isBudgeted(m) && !mayEnter(m.line)) return undefined;
    if (m.fix === "accounts") return `${base}/finance/import?property=${at}`;
    if (m.source === "accounts_and_business")
      return manage ? `${base}/finance/setup?step=costs&property=${at}` : undefined;
    if (m.source === BESIDE_ACCOUNTS)
      return manage && m.places?.length && (setup.sees_pay || !isPayLine(m.line))
        ? `${base}/finance/setup?step=costs&property=${m.places[0]}`
        : undefined;
    if (m.fix === "sources")
      return manage && place && (setup.sees_pay || !isPayLine(m.line))
        ? `${base}/finance/setup?step=sources&property=${place}`
        : undefined;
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
        enter: mayEnter(m.line),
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
      {accounts}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {places.map((place) => {
          const list = missing.get(place.id) ?? [];
          const gaps = (place.id && days.get(place.id)) || [];
          if (list.length + gaps.length === 0)
            return (
              <TintBox key={place.id} heading="h3" tone="peach" title={place.name}>
                <BoxBody>
                  <p>
                    {loaded.closed.includes(place.id)
                      ? t("closedWhere", { month: words })
                      : t(current ? "completeWhere" : "noneMissing")}
                  </p>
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
                <li key={m.line}>
                  <ListRow
                    href={hrefOf(place.id, m)}
                    title={tf(`lines.${m.line}`)}
                    meta={why(place.id, m)}
                    fullTitle
                    status={{
                      label: t(`status.${m.status}`),
                      tone: m.status === "choose_source" ? "danger" : "neutral",
                    }}
                  />
                  {canBeNothing(m) && mayEnter(m.line) ? (
                    <div className="px-5 pb-3">
                      <NothingSpentForm
                        orgSlug={ws.organisation.slug}
                        place={place.id ?? WHOLE_BUSINESS}
                        month={month}
                        line={m.line}
                      />
                    </div>
                  ) : null}
                </li>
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
      {changed}
      {nothing}
      {note}
    </>
  );
}
