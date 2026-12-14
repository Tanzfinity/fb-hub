import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { getCurrentProperty } from "@/core/properties";
import { listTeam } from "@/core/people";
import { deptClass } from "@/core/department-colours";
import { matchesDept, parseDeptFilter } from "@/modules/rota/dept-filter";
import {
  addDays,
  formatDate,
  formatLongDate,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
} from "@/core/time";
import { cn } from "@/lib/utils";
import { mondayOf, rangeDays } from "@/modules/rota/week";
import { workedHours } from "@/modules/rota/working-time";
import { leaveLabel, leaveTypeNames } from "@/modules/rota/leave-label";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.range");
  return { title: t("title") };
}

const local = (iso: string) => isoToLondonLocal(iso);
const hh = (iso: string) => local(iso).slice(11, 16);

/**
 * A read-only overview of two weeks or a whole month at the current property:
 * one row per person, one column per day, with hours per person and per day.
 * Changes are made in the week view (each day links to its week).
 */
export default async function RotaRangePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/range">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  const t = await getTranslations("rota.range");
  const tw = await getTranslations("rota.weekdays");
  const base = `/app/${ws.organisation.slug}/rota`;
  const today = londonToday();
  const span = sp.span === "month" ? "month" : "fortnight";
  const start =
    typeof sp.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.start) ? sp.start : today;
  const { days, prev, next } = rangeDays(start, span);
  const { current } = await getCurrentProperty(ws);
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader kicker={formatLongDate(new Date())} title={t("title")} />
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const org = ws.organisation.id;
  const fromIso = londonLocalToIso(`${days[0]}T00:00`)!;
  const toIso = londonLocalToIso(`${addDays(days[days.length - 1], 1)}T00:00`)!;
  const [team, shiftsRes, leaveRes, departmentsRes, typesRes] = await Promise.all([
    listTeam(ws),
    fetchAll((from, to) =>
      supabase
        .from("shifts")
        .select("id, membership_id, department_id, starts_at, ends_at, break_minutes, status")
        .eq("organisation_id", org)
        .eq("location_id", current.id)
        .gte("starts_at", fromIso)
        .lt("starts_at", toIso)
        .order("starts_at")
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("leave_requests")
      .select("membership_id, starts_on, ends_on, leave_type_id")
      .eq("organisation_id", org)
      .eq("status", "approved")
      .lte("starts_on", days[days.length - 1])
      .gte("ends_on", days[0]),
    supabase
      .from("departments")
      .select("id, name, colour")
      .eq("organisation_id", org)
      .eq("location_id", current.id),
    // Owner decision M5: a leave block names its type (RLS still decides which rows show).
    supabase.from("leave_types").select("id, name").eq("organisation_id", org),
  ]);
  const typeNames = leaveTypeNames(typesRes.data);
  const colour = new Map((departmentsRes.data ?? []).map((d) => [d.id, d.colour]));
  const deptSel = parseDeptFilter(sp.dept, departmentsRes.data ?? []);
  const dept = deptSel.param;
  const shifts = (shiftsRes.data ?? []).filter((s) => matchesDept(deptSel, s.department_id));
  const leave = leaveRes.data ?? [];
  const hours = (s: (typeof shifts)[number]) =>
    workedHours({ startsAt: s.starts_at, endsAt: s.ends_at, breakMinutes: s.break_minutes });
  const people = team
    .filter(
      (m) =>
        shifts.some((s) => s.membership_id === m.membershipId) ||
        (deptSel.all && m.locationIds.includes(current.id)),
    )
    .sort((a, b) => a.name.localeCompare(b.name, "en-GB"));
  const dayOf = (iso: string) => local(iso).slice(0, 10);
  const round = (n: number) => Math.round(n * 10) / 10;
  const dow = (d: string) => ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const href = (over: Record<string, string>) =>
    `${base}/range?${new URLSearchParams({ start, span, dept, ...over }).toString()}`;
  const open = shifts.filter((s) => !s.membership_id);
  const total = shifts.reduce((n, s) => n + hours(s), 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t(span === "month" ? "monthTitle" : "fortnightTitle", {
          from: formatDate(days[0]),
          to: formatDate(days[days.length - 1]),
        })}
        description={t("description")}
      />
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button asChild variant="secondary" size="sm">
          <Link href={`${base}?week=${mondayOf(days[0])}&dept=${encodeURIComponent(dept)}`}>
            <ArrowLeft aria-hidden />
            {t("backToWeek")}
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={href({ start: prev })} aria-label={t("previous")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={href({ start: next })} aria-label={t("next")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
        <Link
          href={href({ span: span === "month" ? "fortnight" : "month" })}
          className="text-primary text-sm font-semibold hover:underline"
        >
          {t(span === "month" ? "showFortnight" : "showMonth")}
        </Link>
        <span className="text-muted-foreground ml-auto text-sm">
          {t("summary", {
            hours: round(total),
            shifts: shifts.length,
            open: open.length,
          })}
        </span>
      </div>
      {can(ws, "rota.manage") ? null : (
        <p className="text-muted-foreground text-sm">{t("publishedOnly")}</p>
      )}
      <Card>
        <CardContent className="p-0">
          <TableScroll>
            <Table className="text-xs" style={{ minWidth: `${160 + days.length * 52}px` }}>
              <caption className="sr-only">{t("caption")}</caption>
              <TableHeader>
                <tr>
                  <TableHead className="sticky left-0 w-40 p-2 font-semibold">
                    {t("person")}
                  </TableHead>
                  {days.map((d) => (
                    <TableHead
                      key={d}
                      className={cn(
                        "p-1 text-center font-semibold",
                        d === today && "bg-accent/10",
                        dow(d) >= 6 && "bg-surface-muted",
                      )}
                    >
                      <Link
                        href={`${base}?week=${mondayOf(d)}&view=day&day=${d}`}
                        className="hover:underline"
                      >
                        <span className="block">{tw(String(dow(d))).slice(0, 3)}</span>
                        <span className="text-muted-foreground block font-normal">
                          {d.slice(8, 10)}
                        </span>
                      </Link>
                    </TableHead>
                  ))}
                  <TableHead className="p-2 text-right font-semibold">{t("hours")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {people.map((p) => {
                  const mine = shifts.filter((s) => s.membership_id === p.membershipId);
                  return (
                    <TableRow key={p.membershipId}>
                      <TableRowHead className="bg-surface sticky left-0 truncate p-2 font-semibold">
                        {p.name}
                      </TableRowHead>
                      {days.map((d) => {
                        const onDay = mine.filter((s) => dayOf(s.starts_at) === d);
                        const off = leave.find(
                          (l) =>
                            l.membership_id === p.membershipId &&
                            l.starts_on <= d &&
                            d <= l.ends_on,
                        );
                        const offLabel = off ? leaveLabel(off, typeNames, t("leave")) : "";
                        return (
                          <TableCell
                            key={d}
                            className={cn("p-0.5 align-top", dow(d) >= 6 && "bg-surface-muted/50")}
                          >
                            {onDay.map((s) => (
                              <span
                                key={s.id}
                                className={cn(
                                  s.department_id
                                    ? deptClass(colour.get(s.department_id) ?? "slate")
                                    : "",
                                  "dept-tint block rounded px-0.5 py-0.5 text-center tabular-nums",
                                  s.status === "draft" && "border-border border border-dashed",
                                )}
                              >
                                {hh(s.starts_at)}
                                <span className="block">{hh(s.ends_at)}</span>
                              </span>
                            ))}
                            {off ? (
                              <Badge
                                tone="info"
                                className="w-full justify-center px-0.5 text-[10px]"
                                title={offLabel}
                              >
                                <span className="min-w-0 truncate">{offLabel}</span>
                              </Badge>
                            ) : null}
                          </TableCell>
                        );
                      })}
                      <TableCell className="p-2 text-right font-semibold tabular-nums">
                        {round(mine.reduce((n, s) => n + hours(s), 0))}
                      </TableCell>
                    </TableRow>
                  );
                })}
                <TableRow>
                  <TableRowHead className="bg-surface sticky left-0 p-2 font-semibold">
                    {t("open")}
                  </TableRowHead>
                  {days.map((d) => {
                    const n = open.filter((s) => dayOf(s.starts_at) === d).length;
                    return (
                      <TableCell key={d} className="p-1 text-center tabular-nums">
                        {n || ""}
                      </TableCell>
                    );
                  })}
                  <TableCell />
                </TableRow>
              </TableBody>
              <tfoot>
                <TableRow>
                  <TableRowHead className="bg-surface sticky left-0 border-t p-2 font-semibold">
                    {t("dayHours")}
                  </TableRowHead>
                  {days.map((d) => (
                    <TableCell
                      key={d}
                      className="border-t p-1 text-center font-semibold tabular-nums"
                    >
                      {round(
                        shifts
                          .filter((s) => dayOf(s.starts_at) === d)
                          .reduce((n, s) => n + hours(s), 0),
                      ) || ""}
                    </TableCell>
                  ))}
                  <TableCell className="border-t p-2 text-right font-semibold tabular-nums">
                    {round(total)}
                  </TableCell>
                </TableRow>
              </tfoot>
            </Table>
          </TableScroll>
        </CardContent>
      </Card>
    </div>
  );
}
