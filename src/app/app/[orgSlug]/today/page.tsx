import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import {
  ListChecks,
  MessagesSquare,
  SprayCan,
  SquareCheckBig,
  Thermometer,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { HeroCard } from "@/components/ui/hero-card";
import { checksLeft } from "@/core/hero-figures";
import { ActionList, getActionItems } from "@/components/action-centre/action-list";
import { WorkingToday } from "@/modules/rota/components/working-today";
import { ClockFeed } from "@/modules/time/components/clock-feed";
import { PmsTodayCard } from "@/modules/pms/components/pms-today-card";
import { getFigures } from "@/modules/pms/queries";
import { figuresByDay, showTodayCard } from "@/modules/pms/format";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, isFrontline, type Workspace } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import {
  addDays,
  formatDate,
  formatDateTime,
  formatClock,
  londonLocalToIso,
  londonToday,
  nowMs,
} from "@/core/time";
import {
  checklistSummary,
  cleaningSummary,
  isoWeekday,
  plannedHours,
  temperatureSummary,
  type CountSummary,
} from "@/core/today";
import { cn } from "@/lib/utils";
import { getTodaysChecklists } from "@/components/overview/todays-checklists";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("todayScreen");
  return { title: t("title") };
}

const none = { data: null } as const;

/**
 * Today at one property: what needs doing now, the day's checks, food safety
 * records, who is working, issues, tasks and the latest handover, so a manager
 * can run the shift from one screen. Everything is read under RLS as the user.
 */
export default async function TodayPage({ params }: PageProps<"/app/[orgSlug]/today">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("todayScreen");
  const { current } = await getCurrentProperty(ws);
  const base = `/app/${ws.organisation.slug}`;
  const today = londonToday();

  const header = (
    <PageHeader
      eyebrow={ws.organisation.name}
      title={current ? t("titleAt", { property: current.name }) : t("title")}
      description={t("description", { date: formatDate(today) })}
    />
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }
  if (isFrontline(ws)) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t("frontline")}</Alert>
      </div>
    );
  }

  const m = ws.enabledModules;
  const org = ws.organisation.id;
  const loc = current.id;
  const dayStart = londonLocalToIso(`${today}T00:00`)!;
  const dayEnd = londonLocalToIso(`${addDays(today, 1)}T00:00`)!;
  const fsOn = m.has("food_safety") && can(ws, "food_safety.record");
  const rotaManager = m.has("rota") && can(ws, "rota.manage");
  const pmsOn = m.has("pms") && can(ws, "pms.view");
  const tomorrowDay = addDays(today, 1);
  const supabase = await createClient();

  // The Action Centre is the slowest query: it streams in on its own (UrgentStat,
  // ActionList) so the rest of the page does not wait for it.
  const results = await Promise.all([
    m.has("daily_operations") ? getTodaysChecklists(org) : Promise.resolve(none),
    fsOn
      ? supabase
          .from("fs_equipment")
          .select("id")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .is("archived_at", null)
      : Promise.resolve(none),
    fsOn
      ? supabase
          .from("fs_temperature_logs")
          .select("equipment_id, in_range")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .gte("recorded_at", dayStart)
          .lt("recorded_at", dayEnd)
          .limit(1000)
      : Promise.resolve(none),
    fsOn
      ? supabase.rpc("fs_cleaning_schedule", { p_org: org, p_from: today, p_to: today })
      : Promise.resolve(none),
    m.has("incidents")
      ? supabase
          .from("incident_reports")
          .select("id, title, severity, status, reported_at")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .neq("status", "resolved")
          .order("reported_at", { ascending: false })
          .limit(50)
      : Promise.resolve(none),
    m.has("tasks")
      ? supabase
          .from("tasks")
          .select("id, title, priority, due_at, location_id")
          .eq("organisation_id", org)
          .or(`location_id.eq.${loc},location_id.is.null`)
          .eq("status", "open")
          .lt("due_at", dayEnd)
          .order("due_at")
          .limit(50)
      : Promise.resolve(none),
    m.has("handovers")
      ? supabase
          .from("handovers")
          .select("id, shift_label, submitted_at, acknowledged_at, notes")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .order("submitted_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve(none),
    m.has("rota") && can(ws, "rota.view")
      ? supabase
          .from("shifts")
          .select("starts_at, ends_at, break_minutes, membership_id")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .eq("status", "published")
          .lt("starts_at", dayEnd)
          .gt("ends_at", dayStart)
          .limit(1000)
      : Promise.resolve(none),
    m.has("rota")
      ? supabase
          .from("rota_opening_hours")
          .select("closed, opens_at, closes_at")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .eq("weekday", isoWeekday(today))
          .maybeSingle()
      : Promise.resolve(none),
    m.has("rota")
      ? supabase
          .from("rota_events")
          .select("id, kind, name")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .lte("starts_on", today)
          .gte("ends_on", today)
          .order("starts_on")
      : Promise.resolve(none),
    rotaManager
      ? supabase
          .from("rota_forecasts")
          .select("covers, sales_pence, note")
          .eq("organisation_id", org)
          .eq("location_id", loc)
          .eq("day", today)
          .maybeSingle()
      : Promise.resolve(none),
    // Hotel figures for today and tomorrow (getFigures throws; a failure shows the alert).
    pmsOn
      ? getFigures(org, [loc], today, tomorrowDay).then(
          (data) => ({ data, error: null }),
          (error: unknown) => ({ data: null, error }),
        )
      : Promise.resolve(none),
  ]);
  const [
    { data: checklists },
    { data: equipment },
    { data: temps },
    { data: cleaning },
    { data: issues },
    { data: tasks },
    { data: handover },
    { data: shifts },
    { data: hours },
    { data: events },
    { data: forecast },
    { data: pmsRows },
  ] = results;
  // A failed query must not read as "nothing to do".
  const loadFailed = results.some((r) => "error" in r && r.error);

  const checks = (checklists ?? []).filter((c) => c.location_id === loc);
  const checkSum = checklistSummary(checks);
  const tempSum = temperatureSummary(
    (equipment ?? []).map((e) => e.id),
    temps ?? [],
  );
  const cleanRows = (cleaning ?? []).filter((c) => c.location_id === loc && c.period_end >= today);
  const cleanSum = cleaningSummary(cleanRows);
  const openIssues = issues ?? [];
  const dueTasks = tasks ?? [];
  const staffHours = shifts ? plannedHours(shifts, dayStart, dayEnd) : null;
  const people = shifts ? new Set(shifts.map((s) => s.membership_id).filter(Boolean)).size : null;

  const pmsByDay = figuresByDay(pmsRows ?? []);
  const pmsToday = pmsByDay.get(today) ?? null;
  const pmsTomorrow = pmsByDay.get(tomorrowDay) ?? null;

  const openingLine = hours
    ? hours.closed
      ? t("closedToday")
      : hours.opens_at && hours.closes_at
        ? t("openHours", { opens: hours.opens_at.slice(0, 5), closes: hours.closes_at.slice(0, 5) })
        : null
    : null;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {loadFailed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {openingLine || events?.length ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {openingLine ? (
            <Badge tone={hours?.closed ? "warning" : "info"}>{openingLine}</Badge>
          ) : null}
          {(events ?? []).map((e) => (
            <Badge key={e.id} tone={e.kind === "blackout" ? "warning" : "neutral"}>
              {e.name}
            </Badge>
          ))}
        </div>
      ) : null}

      {m.has("daily_operations") ? (
        <HeroCard
          title={t("hero.title")}
          period={t("hero.period")}
          value={checksLeft(checkSum)}
          unit={t("hero.of", { total: checkSum.total })}
          pill={
            checkSum.problem
              ? { label: t("hero.overdue", { count: checkSum.problem }), tone: "danger" }
              : undefined
          }
          zeroNote={checkSum.total ? t("hero.allDone") : t("hero.noneDue")}
          href={`${base}/checklists`}
          linkLabel={t("hero.link")}
          className="max-w-xl"
        />
      ) : null}

      <ul
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
        aria-label={t("summary")}
      >
        <Suspense
          fallback={
            <Stat
              icon={ListChecks}
              label={t("stats.urgent")}
              value="…"
              tone="ok"
              href={`${base}/actions`}
            />
          }
        >
          <UrgentStat ws={ws} loc={loc} label={t("stats.urgent")} href={`${base}/actions`} />
        </Suspense>
        {fsOn ? (
          <Stat
            icon={Thermometer}
            label={t("stats.temperatures")}
            sum={tempSum}
            problemLabel={t("stats.outOfRange", { count: tempSum.problem })}
            href={`${base}/food-safety`}
          />
        ) : null}
        {fsOn ? (
          <Stat
            icon={SprayCan}
            label={t("stats.cleaning")}
            sum={cleanSum}
            problemLabel={t("stats.missed", { count: cleanSum.problem })}
            href={`${base}/food-safety/cleaning`}
          />
        ) : null}
        {m.has("incidents") ? (
          <Stat
            icon={TriangleAlert}
            label={t("stats.issues")}
            value={String(openIssues.length)}
            tone={openIssues.length ? "warning" : "ok"}
            href={`${base}/issues`}
          />
        ) : null}
        {staffHours !== null ? (
          <Stat
            icon={Users}
            label={t("stats.staff")}
            value={String(people ?? 0)}
            sub={t("stats.staffHours", { hours: staffHours })}
            tone="ok"
            href={`${base}/rota?view=day&day=${today}`}
          />
        ) : null}
      </ul>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t("doNow")}</CardTitle>
            <CardDescription>{t("doNowHint")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<ListSkeleton />}>
              <ActionList ws={ws} limit={8} locationId={loc} />
            </Suspense>
          </CardContent>
        </Card>

        {m.has("rota") && can(ws, "rota.view") ? (
          <Suspense fallback={<CardSkeleton />}>
            <WorkingToday ws={ws} />
          </Suspense>
        ) : null}

        {pmsOn && showTodayCard(pmsRows, can(ws, "pms.manage")) ? (
          <PmsTodayCard
            figures={pmsToday}
            tomorrow={pmsTomorrow}
            practice={(pmsToday ?? pmsTomorrow)?.source === "practice"}
            syncedAt={(pmsToday ?? pmsTomorrow)?.synced_at ?? null}
            settingsHref={can(ws, "pms.manage") ? `${base}/settings/integrations` : null}
            now={nowMs()}
          />
        ) : null}

        {m.has("daily_operations") ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("checksTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {checks.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t("noChecks")}</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {[...checks]
                    .sort((a, b) => (a.due_time ?? "99").localeCompare(b.due_time ?? "99"))
                    .map((c) => (
                      <li key={`${c.template_id}-${c.run_id ?? ""}`}>
                        <Link
                          href={
                            c.run_id ? `${base}/checklists/runs/${c.run_id}` : `${base}/checklists`
                          }
                          className="hover:bg-surface-muted -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                        >
                          <span className="text-muted-foreground w-12 shrink-0 tabular-nums">
                            {c.due_time ? c.due_time.slice(0, 5) : t("anyTime")}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{c.template_name}</span>
                          <Badge
                            tone={
                              c.run_status === "completed"
                                ? "success"
                                : c.is_overdue
                                  ? "danger"
                                  : c.run_status
                                    ? "info"
                                    : "neutral"
                            }
                          >
                            {c.run_status === "completed"
                              ? t("status.done")
                              : c.is_overdue
                                ? t("status.overdue")
                                : c.run_status
                                  ? t("status.started")
                                  : t("status.toDo")}
                          </Badge>
                        </Link>
                      </li>
                    ))}
                </ul>
              )}
            </CardContent>
          </Card>
        ) : null}

        {fsOn && cleanRows.length ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("cleaningTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-1">
                {cleanRows.map((c) => (
                  <li
                    key={`${c.task_id}-${c.period_start}`}
                    className="flex items-center gap-2 py-1 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {c.title}
                      {c.area ? <span className="text-muted-foreground"> · {c.area}</span> : null}
                    </span>
                    <Badge
                      tone={
                        c.status === "done"
                          ? "success"
                          : c.status === "late"
                            ? "warning"
                            : c.status === "missed"
                              ? "danger"
                              : "neutral"
                      }
                    >
                      {t(`cleaningStatus.${c.status}`)}
                    </Badge>
                  </li>
                ))}
              </ul>
              <Link
                href={`${base}/food-safety/cleaning`}
                className="text-primary mt-2 inline-block text-sm font-semibold hover:underline"
              >
                {t("openCleaning")}
              </Link>
            </CardContent>
          </Card>
        ) : null}

        {m.has("time_attendance") && can(ws, "time.manage") ? (
          <Suspense fallback={<CardSkeleton />}>
            <ClockFeed ws={ws} />
          </Suspense>
        ) : null}

        {rotaManager && (forecast || staffHours !== null) ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("forecastTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {forecast?.covers != null ? (
                <p>{t("forecastCovers", { covers: forecast.covers })}</p>
              ) : (
                <p className="text-muted-foreground">{t("noForecast")}</p>
              )}
              {forecast?.covers && staffHours ? (
                <p>
                  {t("coversPerHour", {
                    value: (forecast.covers / staffHours).toFixed(1),
                  })}
                </p>
              ) : null}
              {forecast?.note ? <p className="text-muted-foreground">{forecast.note}</p> : null}
              <Link
                href={`${base}/rota/planning`}
                className="text-primary text-sm font-semibold hover:underline"
              >
                {t("openPlanning")}
              </Link>
            </CardContent>
          </Card>
        ) : null}

        {m.has("incidents") ? (
          <ListCard
            icon={TriangleAlert}
            title={t("issuesTitle")}
            empty={t("noIssues")}
            more={{ href: `${base}/issues`, label: t("openIssues") }}
            rows={openIssues.slice(0, 5).map((i) => ({
              key: i.id,
              href: `${base}/issues/${i.id}`,
              label: i.title,
              meta: formatDateTime(i.reported_at),
              badge: i.severity === "high" || i.severity === "critical" ? t("high") : null,
            }))}
          />
        ) : null}

        {m.has("tasks") ? (
          <ListCard
            icon={SquareCheckBig}
            title={t("tasksTitle")}
            empty={t("noTasks")}
            more={{ href: `${base}/tasks`, label: t("openTasks") }}
            rows={dueTasks.slice(0, 5).map((task) => ({
              key: task.id,
              href: `${base}/tasks/${task.id}`,
              label: task.title,
              meta: !task.due_at
                ? ""
                : Date.parse(task.due_at) < Date.parse(dayStart)
                  ? t("overdueSince", { when: formatDateTime(task.due_at) })
                  : t("dueAt", { time: formatClock(task.due_at) }),
              badge:
                task.due_at && Date.parse(task.due_at) < Date.parse(dayStart) ? t("late") : null,
            }))}
          />
        ) : null}

        {m.has("handovers") ? (
          <Card>
            <CardHeader className="flex-row items-center gap-3">
              <MessagesSquare className="text-primary size-5" aria-hidden />
              <CardTitle>{t("handoverTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {handover ? (
                <Link
                  href={`${base}/handovers/${handover.id}`}
                  className="hover:bg-surface-muted -mx-2 flex flex-col gap-1 rounded-md px-2 py-1.5"
                >
                  <span className="flex items-center gap-2 font-medium">
                    {handover.shift_label} · {formatDateTime(handover.submitted_at)}
                    <Badge tone={handover.acknowledged_at ? "success" : "warning"}>
                      {handover.acknowledged_at ? t("acknowledged") : t("awaiting")}
                    </Badge>
                  </span>
                  {handover.notes ? (
                    <span className="text-muted-foreground line-clamp-2">{handover.notes}</span>
                  ) : null}
                </Link>
              ) : (
                <p className="text-muted-foreground">{t("noHandover")}</p>
              )}
              <Link
                href={`${base}/handovers/new`}
                className="text-primary font-semibold hover:underline"
              >
                {t("writeHandover")}
              </Link>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

async function UrgentStat({
  ws,
  loc,
  label,
  href,
}: {
  ws: Workspace;
  loc: string;
  label: string;
  href: string;
}) {
  const items = await getActionItems(ws);
  const urgent = (items ?? []).filter(
    (i) => !i.snoozed_until && (!i.location_id || i.location_id === loc) && i.severity === 1,
  ).length;
  return (
    <Stat
      icon={ListChecks}
      label={label}
      value={items ? String(urgent) : "–"}
      tone={urgent ? "danger" : "ok"}
      href={href}
    />
  );
}

function CardSkeleton() {
  return <Skeleton className="h-64 rounded-lg" />;
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-10" />
      ))}
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  sum,
  problemLabel,
  sub,
  tone,
  href,
}: {
  icon: LucideIcon;
  label: string;
  value?: string;
  sum?: CountSummary;
  problemLabel?: string;
  sub?: string;
  tone?: "ok" | "warning" | "danger";
  href: string;
}) {
  const level = sum ? (sum.problem ? "danger" : sum.done < sum.total ? "warning" : "ok") : tone;
  return (
    <li>
      <Link
        href={href}
        className={cn(
          "border-border bg-surface hover:bg-surface-muted flex h-full flex-col gap-1 rounded-md border border-l-4 p-3",
          level === "danger"
            ? "border-l-danger"
            : level === "warning"
              ? "border-l-warning"
              : "border-l-success",
        )}
      >
        <span className="text-muted-foreground flex items-center gap-2 text-xs font-semibold">
          <Icon className="size-4" aria-hidden />
          {label}
        </span>
        <span className="text-2xl font-extrabold tabular-nums">
          {sum ? (
            <>
              {sum.done}
              <span className="text-muted-foreground text-base font-light"> / {sum.total}</span>
            </>
          ) : (
            value
          )}
        </span>
        {sub ? <span className="text-muted-foreground text-xs">{sub}</span> : null}
        {sum && sum.problem ? (
          <span className="text-danger text-xs font-semibold">{problemLabel}</span>
        ) : null}
      </Link>
    </li>
  );
}

function ListCard({
  icon: Icon,
  title,
  empty,
  rows,
  more,
}: {
  icon: LucideIcon;
  title: string;
  empty: string;
  rows: { key: string; href: string; label: string; meta: string; badge: string | null }[];
  more: { href: string; label: string };
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center gap-3">
        <Icon className="text-primary size-5" aria-hidden />
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{empty}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {rows.map((r) => (
              <li key={r.key}>
                <Link
                  href={r.href}
                  className="hover:bg-surface-muted -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{r.label}</span>
                    {r.meta ? (
                      <span className="text-muted-foreground truncate text-xs">{r.meta}</span>
                    ) : null}
                  </span>
                  {r.badge ? <Badge tone="danger">{r.badge}</Badge> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link href={more.href} className="text-primary text-sm font-semibold hover:underline">
          {more.label}
        </Link>
      </CardContent>
    </Card>
  );
}
