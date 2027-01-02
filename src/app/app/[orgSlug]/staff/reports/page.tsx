import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ShowMoreRows } from "@/components/ui/show-more";
import { PageHeader } from "@/components/app-shell/page-header";
import { WorkforceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { workforceReportAccess } from "@/core/workforce-reports";
import { workforcePeriod } from "@/core/workforce-report-file";
import { getCurrentProperty } from "@/core/properties";
import { displayName, listFormerPeople, listPeopleEver, listTeam } from "@/core/people";
import { formatPence } from "@/core/money";
import {
  addDays,
  formatDate,
  formatDateTime,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
} from "@/core/time";
import { leaveYear } from "@/modules/rota/planning";
import { loadHolidayBalances } from "@/modules/rota/entitlement-data";
import type { HolidayBalance } from "@/modules/rota/entitlement";
import { attendancePatterns, expiringCertificates, overtimeWeeks } from "@/modules/rota/reports";
import { turnover } from "@/modules/staff/turnover";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { TableScroll } from "@/components/ui/table-scroll";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("workforceReports");
  return { title: t("title") };
}

const hours = (mins: number) => Math.round((mins / 60) * 10) / 10;
const none = Promise.resolve({ data: null, error: null });

/**
 * Workforce reports for a period: attendance patterns, overtime, labour cost by
 * property and department, rota changes, pay rate changes, leave balances,
 * qualifications, joiners and leavers. Each section appears only with the
 * right permission; the database checks every one again.
 */
export default async function WorkforceReportsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/reports">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "staff");
  const access = workforceReportAccess(ws);
  if (!access.any) notFound();
  const t = await getTranslations("workforceReports");
  const today = londonToday();
  const { from, to, clamped } = workforcePeriod(sp, today);
  const org = ws.organisation.id;
  // One report at a time; the list holds only those this person may open.
  const reports = (
    [
      ["attendance", access.attendance],
      ["overtime", access.attendance],
      ["training", access.training],
      ["cost", access.pay],
      ["payChanges", access.pay],
      ["rotaChanges", access.rotaChanges],
      ["downloads", access.downloads],
      ["leave", access.leave],
      ["qualifications", access.people],
      ["joiners", access.people],
    ] as const
  )
    .filter(([, allowed]) => allowed)
    .map(([key]) => key);
  const view = reports.find((r) => r === sp.report) ?? reports[0];
  const supabase = await createClient();
  const { current } = await getCurrentProperty(ws);
  const verified = twoStepOk(ws);
  const payOk = access.pay && verified;
  const soon = addDays(today, 30);
  const { from: yearFrom, to: yearTo } = leaveYear(today, 1);

  const [
    team,
    people,
    attendance,
    overtime,
    cost,
    payChanges,
    rotaChanges,
    downloads,
    leavers,
    joiners,
    profiles,
    certs,
    rotaSettings,
    locations,
    departments,
    training,
    turnoverCounts,
  ] = await Promise.all([
    listTeam(ws),
    listPeopleEver(ws),
    loaded(
      view === "attendance" && current
        ? supabase.rpc("attendance_summary", { p_location: current.id, p_from: from, p_to: to })
        : none,
    ),
    loaded(
      view === "overtime" && current
        ? fetchAll((a, b) =>
            supabase
              .rpc("overtime_summary", { p_location: current.id, p_from: from, p_to: to })
              .order("week_start")
              .order("full_name")
              .order("membership_id")
              .range(a, b),
          )
        : none,
    ),
    loaded(
      payOk && view === "cost" && ws.enabledModules.has("time_attendance")
        ? supabase.rpc("labour_cost_breakdown", { p_org: org, p_from: from, p_to: to })
        : none,
    ),
    // Reading pay changes is recorded in the HR access log, so only when they are shown.
    loaded(
      payOk && view === "payChanges"
        ? supabase.rpc("pay_rate_changes", { p_org: org, p_from: from, p_to: to })
        : none,
    ),
    loaded(
      view === "rotaChanges"
        ? supabase
            .from("audit_logs")
            .select("id, actor_id, action, entity_id, changes, occurred_at")
            .eq("organisation_id", org)
            .eq("entity_type", "shifts")
            .gte("occurred_at", londonLocalToIso(`${from}T00:00`)!)
            .lt("occurred_at", londonLocalToIso(`${addDays(to, 1)}T00:00`)!)
            .order("occurred_at", { ascending: false })
            .limit(100)
        : none,
    ),
    loaded(
      view === "downloads"
        ? supabase
            .from("audit_logs")
            .select("id, actor_id, changes, occurred_at")
            .eq("organisation_id", org)
            .eq("entity_type", "export")
            .gte("occurred_at", londonLocalToIso(`${from}T00:00`)!)
            .lt("occurred_at", londonLocalToIso(`${addDays(to, 1)}T00:00`)!)
            .order("occurred_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(100)
        : none,
    ),
    loaded(
      access.leavers && view === "joiners"
        ? supabase.rpc("team_leavers", { p_org: org, p_from: from, p_to: to })
        : none,
    ),
    loaded(
      view === "joiners"
        ? fetchAll((a, b) =>
            supabase
              .from("memberships")
              .select("id, joined_at")
              .eq("organisation_id", org)
              .gte("joined_at", londonLocalToIso(`${from}T00:00`)!)
              .lt("joined_at", londonLocalToIso(`${addDays(to, 1)}T00:00`)!)
              .order("id")
              .range(a, b),
          )
        : none,
    ),
    loaded(
      view === "joiners"
        ? fetchAll((a, b) =>
            supabase
              .from("staff_profiles")
              .select("membership_id, start_date, job_title")
              .eq("organisation_id", org)
              .order("membership_id")
              .range(a, b),
          )
        : none,
    ),
    loaded(
      view === "qualifications"
        ? fetchAll((a, b) =>
            supabase
              .from("certificates")
              .select("id, membership_id, name, expires_on")
              .eq("organisation_id", org)
              .order("membership_id")
              .order("id")
              .range(a, b),
          )
        : none,
    ),
    loaded(
      view === "leave"
        ? supabase
            .from("rota_settings")
            .select("leave_year_start_month")
            .eq("organisation_id", org)
            .maybeSingle()
        : none,
    ),
    loaded(supabase.from("locations").select("id, name").eq("organisation_id", org)),
    loaded(supabase.from("departments").select("id, name").eq("organisation_id", org)),
    loaded(
      view === "training"
        ? supabase.rpc("training_report", { p_org: org, p_from: from, p_to: to })
        : none,
    ),
    loaded(
      view === "joiners"
        ? supabase.rpc("staff_turnover", { p_org: org, p_from: from, p_to: to }).maybeSingle()
        : none,
    ),
  ]);

  // Leave balances by contract type (hours) need the team, so they come second.
  const startMonth = rotaSettings.data?.leave_year_start_month ?? 1;
  const year = view === "leave" ? leaveYear(today, startMonth) : { from: yearFrom, to: yearTo };
  let holidayFailed = false;
  const holiday =
    view === "leave"
      ? await loadHolidayBalances(
          supabase,
          org,
          team.map((m) => m.membershipId),
          today,
        ).catch(() => {
          holidayFailed = true;
          return new Map<string, HolidayBalance>();
        })
      : new Map<string, HolidayBalance>();

  const counts = turnoverCounts.data;
  const staffTurnover = counts
    ? turnover({
        start: counts.headcount_start,
        end: counts.headcount_end,
        leavers: counts.leavers,
      })
    : null;
  const former = await listFormerPeople(ws);
  const nameOf = new Map([...former, ...team].map((m) => [m.membershipId, m.name]));
  const place = new Map((locations.data ?? []).map((l) => [l.id, l.name]));
  const deptName = new Map((departments.data ?? []).map((d) => [d.id, d.name]));
  const attendanceRows = attendance.data ?? [];
  const flagged = attendanceRows.filter((r) => attendancePatterns(r).length);
  const over = overtimeWeeks(overtime.data ?? []);
  const expiring = expiringCertificates(certs.data ?? [], today, soon);
  const withCert = new Set((certs.data ?? []).map((c) => c.membership_id));
  const noCerts = team.filter((m) => m.inReach && !withCert.has(m.membershipId));
  const startDates = (profiles.data ?? []).filter(
    (p) => p.start_date && p.start_date >= from && p.start_date <= to,
  );
  const joinerIds = new Set([
    ...(joiners.data ?? []).map((j) => j.id),
    ...startDates.map((p) => p.membership_id),
  ]);
  const profileOf = new Map((profiles.data ?? []).map((p) => [p.membership_id, p]));
  const joinedOf = new Map((joiners.data ?? []).map((j) => [j.id, j.joined_at]));
  const balances =
    view === "leave"
      ? team
          .flatMap((m) => {
            const b = holiday.get(m.membershipId);
            return b ? [{ id: m.membershipId, name: m.name, b }] : [];
          })
          .sort(
            (x, y) =>
              (x.b.hasBalance ? x.b.leftHours : Infinity) -
                (y.b.hasBalance ? y.b.leftHours : Infinity) ||
              x.name.localeCompare(y.name, "en-GB"),
          )
      : [];
  const shiftWhen = (changes: unknown) => {
    const c = (changes ?? {}) as Record<string, unknown>;
    const v = c.starts_at as string | { new?: string; old?: string } | undefined;
    const iso = typeof v === "string" ? v : (v?.new ?? v?.old);
    return iso
      ? `${formatDate(isoToLondonLocal(iso).slice(0, 10))} ${isoToLondonLocal(iso).slice(11, 16)}`
      : "";
  };
  const changedKeys = (changes: unknown) =>
    Object.keys((changes ?? {}) as Record<string, unknown>)
      .filter((k) =>
        [
          "starts_at",
          "ends_at",
          "membership_id",
          "status",
          "department_id",
          "break_minutes",
        ].includes(k),
      )
      .map((k) => t(`rotaChanges.fields.${k}`))
      .join(", ");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <WorkforceTabs ws={ws} />

      <form method="get" className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-56 flex-col gap-1">
          <Label htmlFor="wr-report">{t("report")}</Label>
          <Select id="wr-report" name="report" defaultValue={view}>
            {reports.map((r) => (
              <option key={r} value={r}>
                {t(`${r}.title`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="wr-from">{t("from")}</Label>
          <Input id="wr-from" name="from" type="date" defaultValue={from} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="wr-to">{t("to")}</Label>
          <Input id="wr-to" name="to" type="date" defaultValue={to} />
        </div>
        <Button type="submit" variant="secondary">
          {t("show")}
        </Button>
        <p className="text-muted-foreground flex min-h-11 items-center text-sm">
          {t("period", { from: formatDate(from), to: formatDate(to) })}
          {current ? ` · ${current.name}` : ""}
        </p>
      </form>
      {clamped ? <Alert tone="info">{t("clamped")}</Alert> : null}

      {view === "attendance" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("attendance.title")}</CardTitle>
            <CardDescription>{t("attendance.description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert tone="info" title={t("attendance.fairUseTitle")}>
              {t("attendance.fairUse")}
            </Alert>
            {flagged.length ? (
              <ul className="flex flex-col gap-2" aria-label={t("attendance.patterns")}>
                {flagged.map((r) => (
                  <li key={r.membership_id}>
                    <span>
                      <span className="font-semibold">{r.full_name}</span>
                      {": "}
                      {attendancePatterns(r)
                        .map((p) =>
                          t(`attendance.pattern.${p}`, {
                            late: r.late_count,
                            noShows: r.no_shows,
                            early: r.early_count,
                          }),
                        )
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {attendanceRows.length ? (
              <TableScroll>
                <Table className="min-w-[560px]">
                  <caption className="sr-only">{t("attendance.title")}</caption>
                  <TableHeader>
                    <tr>
                      <TableHead>{t("person")}</TableHead>
                      <TableHead className="text-right">{t("attendance.shifts")}</TableHead>
                      <TableHead className="text-right">{t("attendance.late")}</TableHead>
                      <TableHead className="text-right">{t("attendance.lateMinutes")}</TableHead>
                      <TableHead className="text-right">{t("attendance.early")}</TableHead>
                      <TableHead className="text-right">{t("attendance.noShows")}</TableHead>
                      <TableHead className="text-right">{t("attendance.recorded")}</TableHead>
                    </tr>
                  </TableHeader>
                  <ShowMoreRows as="tbody" columns={7} className="tabular-nums">
                    {attendanceRows.map((r) => (
                      <TableRow key={r.membership_id}>
                        <TableCell>{r.full_name}</TableCell>
                        <TableCell className="text-right">{r.shifts}</TableCell>
                        <TableCell className="text-right">{r.late_count}</TableCell>
                        <TableCell className="text-right">{r.late_minutes}</TableCell>
                        <TableCell className="text-right">{r.early_count}</TableCell>
                        <TableCell className="text-right">{r.no_shows}</TableCell>
                        <TableCell className="text-right">{r.recorded_absences ?? "–"}</TableCell>
                      </TableRow>
                    ))}
                  </ShowMoreRows>
                </Table>
              </TableScroll>
            ) : (
              <p className="text-muted-foreground text-sm">{t("attendance.empty")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {view === "overtime" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("overtime.title")}</CardTitle>
            <CardDescription>{t("overtime.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {over.length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {over.map((r) => (
                  <li
                    key={`${r.membershipId}-${r.weekStart}`}
                    className="flex flex-wrap justify-between gap-2 py-2"
                  >
                    <span>
                      <span className="font-semibold">{r.name}</span> ·{" "}
                      {t("overtime.week", { date: formatDate(r.weekStart) })}
                    </span>
                    <span className="tabular-nums">
                      {t("overtime.line", {
                        worked: hours(r.workedMinutes),
                        contracted: r.contractedHours,
                        over: hours(r.overMinutes),
                      })}
                    </span>
                  </li>
                ))}
              </ShowMoreRows>
            ) : (
              <p className="text-muted-foreground text-sm">{t("overtime.empty")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {view === "training" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("training.title")}</CardTitle>
            <CardDescription>{t("training.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {(training.data ?? []).length ? (
              <TableScroll>
                <Table>
                  <caption className="sr-only">{t("training.title")}</caption>
                  <TableHeader>
                    <tr>
                      <TableHead>{t("training.date")}</TableHead>
                      <TableHead>{t("training.person")}</TableHead>
                      <TableHead>{t("cost.department")}</TableHead>
                      <TableHead className="text-right">{t("training.rota")}</TableHead>
                      <TableHead className="text-right">{t("training.worked")}</TableHead>
                      {payOk ? (
                        <TableHead className="text-right">{t("training.paid")}</TableHead>
                      ) : null}
                    </tr>
                  </TableHeader>
                  <ShowMoreRows as="tbody" columns={6} className="tabular-nums">
                    {(training.data ?? []).map((r) => (
                      <TableRow key={r.shift_id}>
                        <TableCell>{formatDate(r.work_date)}</TableCell>
                        <TableCell>{r.full_name}</TableCell>
                        <TableCell>
                          {r.department_id
                            ? (deptName.get(r.department_id) ?? "—")
                            : t("cost.noDepartment")}
                        </TableCell>
                        <TableCell className="text-right">{hours(r.rota_minutes)}</TableCell>
                        <TableCell className="text-right">
                          {r.worked_minutes === null ? "—" : hours(r.worked_minutes)}
                        </TableCell>
                        {payOk ? (
                          <TableCell className="text-right">
                            {r.cost_pence === null ? "—" : formatPence(Number(r.cost_pence))}
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </ShowMoreRows>
                </Table>
              </TableScroll>
            ) : (
              <p className="text-muted-foreground text-sm">{t("training.empty")}</p>
            )}
            <p className="text-muted-foreground mt-3 text-sm">{t("training.hint")}</p>
          </CardContent>
        </Card>
      ) : null}

      {view === "cost" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("cost.title")}</CardTitle>
            <CardDescription>{t("cost.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {!verified ? (
              <p className="text-sm">
                {t("needsTwoStep")}{" "}
                <Link
                  href={`/app/${ws.organisation.slug}/staff/pay`}
                  className="text-accent-text font-semibold hover:underline"
                >
                  {t("verify")}
                </Link>
              </p>
            ) : (cost.data ?? []).length ? (
              <TableScroll>
                <Table>
                  <caption className="sr-only">{t("cost.title")}</caption>
                  <TableHeader>
                    <tr>
                      <TableHead>{t("cost.property")}</TableHead>
                      <TableHead>{t("cost.department")}</TableHead>
                      <TableHead className="text-right">{t("cost.hours")}</TableHead>
                      <TableHead className="text-right">{t("cost.cost")}</TableHead>
                      <TableHead className="text-right">{t("cost.training")}</TableHead>
                    </tr>
                  </TableHeader>
                  <ShowMoreRows as="tbody" columns={5} className="tabular-nums">
                    {(cost.data ?? []).map((r) => (
                      <TableRow key={`${r.location_id}-${r.department_id}`}>
                        <TableCell>{place.get(r.location_id) ?? "—"}</TableCell>
                        <TableCell>
                          {r.department_id
                            ? (deptName.get(r.department_id) ?? "—")
                            : t("cost.noDepartment")}
                        </TableCell>
                        <TableCell className="text-right">{hours(r.worked_minutes)}</TableCell>
                        <TableCell className="text-right">
                          {formatPence(Number(r.cost_pence))}
                          {r.uncosted_entries ? (
                            <span className="text-muted-foreground block text-sm">
                              {t("cost.uncosted", { n: r.uncosted_entries })}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right">
                          {r.training_minutes ? (
                            <>
                              {formatPence(Number(r.training_pence))}
                              <span className="text-muted-foreground block text-sm">
                                {hours(r.training_minutes)}
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </ShowMoreRows>
                </Table>
              </TableScroll>
            ) : (
              <p className="text-muted-foreground text-sm">{t("cost.empty")}</p>
            )}
            {verified ? (
              <p className="text-muted-foreground mt-3 text-sm">{t("cost.disclaimer")}</p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {view === "payChanges" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("payChanges.title")}</CardTitle>
            <CardDescription>{t("payChanges.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {!verified ? (
              <p className="text-sm">{t("needsTwoStep")}</p>
            ) : (payChanges.data ?? []).length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {(payChanges.data ?? []).map((r, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold">{r.full_name}</span> ·{" "}
                      {t("payChanges.effective", { date: formatDate(r.effective_from) })}
                      {r.note ? (
                        <span className="text-muted-foreground block text-sm">{r.note}</span>
                      ) : null}
                    </span>
                    <span className="tabular-nums">
                      {r.previous_pence != null
                        ? t("payChanges.change", {
                            from: formatPence(r.previous_pence),
                            to: formatPence(r.amount_pence),
                            unit: t(`payChanges.unit.${r.pay_type}`),
                          })
                        : t("payChanges.first", {
                            to: formatPence(r.amount_pence),
                            unit: t(`payChanges.unit.${r.pay_type}`),
                          })}
                      <span className="text-muted-foreground block text-right text-sm">
                        {formatDateTime(r.recorded_at)}
                      </span>
                    </span>
                  </li>
                ))}
              </ShowMoreRows>
            ) : (
              <p className="text-muted-foreground text-sm">{t("payChanges.empty")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {view === "rotaChanges" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("rotaChanges.title")}</CardTitle>
            <CardDescription>{t("rotaChanges.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {(rotaChanges.data ?? []).length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {(rotaChanges.data ?? []).map((r) => (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      <span className="font-semibold">
                        {r.actor_id ? displayName(people, r.actor_id) : t("rotaChanges.system")}
                      </span>{" "}
                      {t(`rotaChanges.action.${r.action}`)}
                      {shiftWhen(r.changes)
                        ? ` · ${t("rotaChanges.shift", { when: shiftWhen(r.changes) })}`
                        : ""}
                      {r.action === "update" && changedKeys(r.changes) ? (
                        <span className="text-muted-foreground block text-sm">
                          {t("rotaChanges.changed", { fields: changedKeys(r.changes) })}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {formatDateTime(r.occurred_at)}
                    </span>
                  </li>
                ))}
              </ShowMoreRows>
            ) : (
              <p className="text-muted-foreground text-sm">{t("rotaChanges.empty")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {view === "downloads" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("downloads.title")}</CardTitle>
            <CardDescription>{t("downloads.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {(downloads.data ?? []).length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {(downloads.data ?? []).map((r) => {
                  const c = (r.changes ?? {}) as Record<string, string | number | undefined>;
                  const kind = ["rota", "timesheets", "payroll", "competency"].includes(
                    String(c.kind),
                  )
                    ? String(c.kind)
                    : "other";
                  const period = c.week
                    ? t("downloads.week", { date: formatDate(String(c.week)) })
                    : c.from && c.to
                      ? t("downloads.period", {
                          from: formatDate(String(c.from)),
                          to: formatDate(String(c.to)),
                        })
                      : "";
                  return (
                    <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2">
                      <span>
                        <span className="font-semibold">
                          {r.actor_id ? displayName(people, r.actor_id) : t("rotaChanges.system")}
                        </span>{" "}
                        {t(`downloads.kind.${kind}`)}
                        {period ? ` · ${period}` : ""}
                        <span className="text-muted-foreground block text-sm">
                          {t("downloads.detail", {
                            format: String(c.format ?? "csv").toUpperCase(),
                            rows: Number(c.rows ?? 0),
                          })}
                        </span>
                      </span>
                      <span className="text-muted-foreground text-sm">
                        {formatDateTime(r.occurred_at)}
                      </span>
                    </li>
                  );
                })}
              </ShowMoreRows>
            ) : (
              <p className="text-muted-foreground text-sm">{t("downloads.empty")}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {view === "leave" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("leave.title")}</CardTitle>
            <CardDescription>
              {t("leave.description", { from: formatDate(year.from), to: formatDate(year.to) })}
            </CardDescription>
            <p className="text-muted-foreground text-sm">{t("leave.accuracy")}</p>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {holidayFailed ? <Alert tone="danger">{t("leave.failed")}</Alert> : null}
            <TableScroll>
              <Table className="min-w-[560px]">
                <caption className="sr-only">{t("leave.title")}</caption>
                <TableHeader>
                  <tr>
                    <TableHead>{t("person")}</TableHead>
                    <TableHead>{t("leave.basis")}</TableHead>
                    <TableHead className="text-right">{t("leave.entitlement")}</TableHead>
                    <TableHead className="text-right">{t("leave.booked")}</TableHead>
                    <TableHead className="text-right">{t("leave.pending")}</TableHead>
                    <TableHead className="text-right">{t("leave.left")}</TableHead>
                  </tr>
                </TableHeader>
                <ShowMoreRows as="tbody" columns={6} className="tabular-nums">
                  {balances.map(({ id, name, b }) => (
                    <TableRow key={id}>
                      <TableCell>{name}</TableCell>
                      <TableCell>{t(`leave.bases.${b.basis}`)}</TableCell>
                      {b.hasBalance ? (
                        <>
                          <TableCell className="text-right">
                            {t("leave.hours", { n: b.entitlementHours })}
                            {b.manual ? ` (${t("leave.manual")})` : ""}
                          </TableCell>
                          <TableCell className="text-right">
                            {t("leave.hours", { n: b.bookedHours })}
                            {b.nextYear?.bookedHours ? (
                              <span className="text-muted-foreground block text-sm">
                                {t("leave.nextYear", { n: b.nextYear.bookedHours })}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right">
                            {t("leave.hours", { n: b.pendingHours })}
                            {b.nextYear?.pendingHours ? (
                              <span className="text-muted-foreground block text-sm">
                                {t("leave.nextYear", { n: b.nextYear.pendingHours })}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right font-semibold">
                            {b.leftHours < 0 ? (
                              <Badge tone="warning">{t("leave.hours", { n: b.leftHours })}</Badge>
                            ) : (
                              t("leave.hours", { n: b.leftHours })
                            )}
                            {b.leftDays !== null ? (
                              <span className="text-muted-foreground block text-sm font-normal">
                                {t("leave.days", { n: b.leftDays })}
                              </span>
                            ) : null}
                          </TableCell>
                        </>
                      ) : (
                        <TableCell colSpan={4} className="text-muted-foreground">
                          {t(`leave.none.${b.reason}`)}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </ShowMoreRows>
              </Table>
            </TableScroll>
          </CardContent>
        </Card>
      ) : null}

      {view === "qualifications" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("qualifications.title")}</CardTitle>
            <CardDescription>{t("qualifications.description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {expiring.length ? (
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {expiring.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <Link
                        href={`/app/${ws.organisation.slug}/staff/${c.membership_id}?tab=qualifications`}
                        className="font-semibold hover:underline"
                      >
                        {nameOf.get(c.membership_id) ?? t("someone")}
                      </Link>{" "}
                      · {c.name}
                    </span>
                    <Badge tone={c.expired ? "danger" : "warning"}>
                      {t(c.expired ? "qualifications.expired" : "qualifications.expires", {
                        date: formatDate(c.expires_on),
                      })}
                    </Badge>
                  </li>
                ))}
              </ShowMoreRows>
            ) : (
              <p className="text-muted-foreground">{t("qualifications.empty")}</p>
            )}
            {noCerts.length ? (
              <p>
                <span className="font-semibold">
                  {t("qualifications.none", { n: noCerts.length })}
                </span>{" "}
                {noCerts.map((m) => m.name).join(", ")}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {view === "joiners" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("joiners.title")}</CardTitle>
            <CardDescription>{t("joiners.description")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 sm:grid-cols-2">
            <section aria-labelledby="turnover-heading" className="sm:col-span-full">
              <h3 id="turnover-heading" className="mb-2 font-semibold">
                {t("joiners.turnover.title")}
              </h3>
              {counts && staffTurnover ? (
                <div className="flex flex-col gap-1">
                  <p className="font-semibold tabular-nums">
                    {staffTurnover.rate !== null
                      ? `${t("joiners.turnover.rate", { rate: staffTurnover.rate })} · `
                      : null}
                    {t("joiners.turnover.leavers", { n: counts.leavers })}
                  </p>
                  <p className="text-muted-foreground tabular-nums">
                    {t("joiners.turnover.average", {
                      average: staffTurnover.average,
                      start: counts.headcount_start,
                      end: counts.headcount_end,
                      from: formatDate(from),
                      to: formatDate(to > today ? today : to),
                    })}
                    {staffTurnover.rate === null ? ` ${t("joiners.turnover.small")}` : null}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {t("joiners.turnover.definition")}
                  </p>
                </div>
              ) : (
                <Alert tone="warning">{t("joiners.turnover.failed")}</Alert>
              )}
            </section>
            <section aria-labelledby="joiners-heading">
              <h3 id="joiners-heading" className="mb-2 font-semibold">
                {t("joiners.joined", { n: joinerIds.size })}
              </h3>
              {joinerIds.size ? (
                <ul className="flex flex-col gap-1">
                  {[...joinerIds].map((id) => (
                    <li key={id}>
                      {nameOf.get(id) ?? t("someone")}
                      <span className="text-muted-foreground">
                        {" · "}
                        {profileOf.get(id)?.start_date
                          ? t("joiners.started", {
                              date: formatDate(profileOf.get(id)!.start_date),
                            })
                          : t("joiners.added", {
                              date: formatDate(isoToLondonLocal(joinedOf.get(id)!).slice(0, 10)),
                            })}
                        {profileOf.get(id)?.job_title ? ` · ${profileOf.get(id)!.job_title}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{t("joiners.noneJoined")}</p>
              )}
            </section>
            <section aria-labelledby="leavers-heading">
              <h3 id="leavers-heading" className="mb-2 font-semibold">
                {t("joiners.left", { n: (leavers.data ?? []).length })}
              </h3>
              {!access.leavers ? (
                <p className="text-muted-foreground">{t("joiners.leaversNeedAll")}</p>
              ) : (leavers.data ?? []).length ? (
                <ul className="flex flex-col gap-1">
                  {(leavers.data ?? []).map((l, i) => (
                    <li key={i}>
                      {l.full_name}
                      <span className="text-muted-foreground">
                        {" · "}
                        {t("joiners.removed", {
                          date: formatDate(isoToLondonLocal(l.left_at).slice(0, 10)),
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">{t("joiners.noneLeft")}</p>
              )}
            </section>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
