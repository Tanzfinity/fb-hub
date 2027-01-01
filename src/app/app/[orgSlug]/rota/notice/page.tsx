import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ShowMoreRows } from "@/components/ui/show-more";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Label, Select } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { listFormerPeople, listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  addDays,
  formatDate,
  formatDateTime,
  isoToLondonLocal,
  londonLocalToIso,
  londonToday,
} from "@/core/time";
import { parseWeek } from "@/modules/rota/week";
import { saveNoticeWindow } from "@/modules/rota/notice-actions";
import {
  DEFAULT_WINDOW_HOURS,
  WINDOW_OPTIONS,
  isShort,
  splitNotice,
  summariseNotices,
  type NoticeKind,
} from "@/modules/rota/notice";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shiftNotice");
  return { title: t("title") };
}

const PERIOD_DAYS = 28;

type NoticeRow = {
  id: string;
  membership_id: string;
  kind: NoticeKind;
  shift_starts_at: string;
  shift_ends_at: string;
  new_starts_at: string | null;
  new_ends_at: string | null;
  told_by: string | null;
  told_at: string;
  notice_minutes: number;
};

/**
 * Shift notice at a property: each time someone was told about a shift and the notice they
 * had, against the business's own window, plus 12-week rota hours per person. Reporting only:
 * no payments are worked out (the Employment Rights Act 2025 rules are not set yet).
 * Needs rota.manage; RLS limits rows to the manager's properties and departments.
 */
export default async function ShiftNoticePage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/notice">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("shiftNotice");
  const tr = await getTranslations("rota");
  const { current } = await getCurrentProperty(ws);
  if (!current)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  const today = londonToday();
  const from = parseWeek(sp.from, addDays(today, -(PERIOD_DAYS - 7)));
  const to = addDays(from, PERIOD_DAYS);
  const showAll = sp.show === "all";
  const base = `/app/${ws.organisation.slug}/rota`;
  const canSetWindow = can(ws, "locations.access_all");
  const supabase = await createClient();
  const [notices, settings, hours, team, former] = await Promise.all([
    fetchAll<NoticeRow>((a, b) =>
      supabase
        .from("rota_change_notices")
        .select(
          "id, membership_id, kind, shift_starts_at, shift_ends_at, new_starts_at, new_ends_at, told_by, told_at, notice_minutes",
        )
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", current.id)
        .gte("told_at", londonLocalToIso(`${from}T00:00`) ?? from)
        .lt("told_at", londonLocalToIso(`${to}T00:00`) ?? to)
        .order("told_at", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("rota_settings")
      .select("notice_window_hours")
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle(),
    supabase.rpc("rota_hours_by_person", {
      p_organisation_id: ws.organisation.id,
      p_location_id: current.id,
      p_weeks: 12,
    }),
    listTeam(ws),
    listFormerPeople(ws),
  ]);
  const windowHours = settings.data?.notice_window_hours ?? DEFAULT_WINDOW_HOURS;
  const failed = Boolean(notices.error || settings.error);
  const rows = notices.data ?? [];
  const summary = summariseNotices(rows, windowHours);
  const shown = showAll ? rows : rows.filter((r) => isShort(r.notice_minutes, windowHours));
  const byMember = new Map([...former, ...team].map((p) => [p.membershipId, p.name]));
  const byUser = new Map([...former, ...team].map((p) => [p.userId, p.name]));
  const nameOf = (id: string) => byMember.get(id) ?? t("someone");
  const hoursRows = [...(hours.data ?? [])].sort(
    (a, b) => b.average_weekly_hours - a.average_weekly_hours,
  );
  const options: number[] = (WINDOW_OPTIONS as readonly number[]).includes(windowHours)
    ? [...WINDOW_OPTIONS]
    : [...WINDOW_OPTIONS, windowHours].sort((a, b) => a - b);

  const view = sp.view === "hours" ? "hours" : showAll ? "all" : "short";
  const link = (f: string, v: "short" | "all" | "hours" = view) =>
    `${base}/notice?from=${f}${v === "all" ? "&show=all" : v === "hours" ? "&view=hours" : ""}`;
  const shiftText = (start: string, end: string) => {
    const s = isoToLondonLocal(start);
    const e = isoToLondonLocal(end);
    return `${formatDate(s.slice(0, 10))} ${s.slice(11, 16)}–${e.slice(11, 16)}`;
  };
  const noticeText = (minutes: number) => {
    const n = splitNotice(minutes);
    return n.late ? t("late") : t("noticeLength", { days: n.days, hours: n.hours });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: base, label: tr("backToRota") }}
      />
      <Alert tone="info">{t("lawNote")}</Alert>

      <LinkTabs
        label={t("filter")}
        tabs={[
          { href: link(from, "short"), label: t("showShort"), active: view === "short" },
          { href: link(from, "all"), label: t("showAll"), active: view === "all" },
          { href: link(from, "hours"), label: t("tabHours"), active: view === "hours" },
        ]}
      />

      {view === "hours" ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="icon">
            <Link href={link(addDays(from, -PERIOD_DAYS))} aria-label={t("previous")}>
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <p className="font-semibold">
            {t("period", { start: formatDate(from), end: formatDate(addDays(to, -1)) })}
          </p>
          <Button asChild variant="secondary" size="icon">
            <Link href={link(addDays(from, PERIOD_DAYS))} aria-label={t("next")}>
              <ChevronRight aria-hidden />
            </Link>
          </Button>
        </div>
      )}

      {view === "hours" ? null : failed ? (
        <Alert tone="warning">{t("loadFailed")}</Alert>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("listTitle")}</CardTitle>
              <CardDescription>{t("recordedFrom")}</CardDescription>
              <p className="pt-1">
                {t("told")}: <strong className="tabular-nums">{summary.total}</strong> ·{" "}
                {t("short")}: <strong className="tabular-nums">{summary.short}</strong> ·{" "}
                {t("peopleShort")}: <strong className="tabular-nums">{summary.peopleShort}</strong>
              </p>
            </CardHeader>
            <CardContent>
              {shown.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t(showAll ? "none" : "noneShort", { property: current.name })}
                </p>
              ) : (
                <TableScroll>
                  <Table className="min-w-[760px]">
                    <caption className="sr-only">{t("listTitle")}</caption>
                    <TableHeader>
                      <tr>
                        <TableHead>{t("person")}</TableHead>
                        <TableHead>{t("what")}</TableHead>
                        <TableHead>{t("shift")}</TableHead>
                        <TableHead>{t("toldAt")}</TableHead>
                        <TableHead>{t("notice")}</TableHead>
                      </tr>
                    </TableHeader>
                    <ShowMoreRows as="tbody" columns={5}>
                      {shown.map((r) => {
                        const short = isShort(r.notice_minutes, windowHours);
                        const by = r.told_by ? byUser.get(r.told_by) : undefined;
                        return (
                          <TableRow key={r.id}>
                            <TableRowHead className="font-semibold">
                              {nameOf(r.membership_id)}
                            </TableRowHead>
                            <TableCell>{t(`kinds.${r.kind}`)}</TableCell>
                            <TableCell className="whitespace-nowrap tabular-nums">
                              {shiftText(r.shift_starts_at, r.shift_ends_at)}
                              {r.new_starts_at && r.new_ends_at ? (
                                <span className="text-muted-foreground block text-sm">
                                  {t("changedTo", {
                                    time: shiftText(r.new_starts_at, r.new_ends_at),
                                  })}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell className="tabular-nums">
                              {formatDateTime(r.told_at)}
                              {by ? (
                                <span className="text-muted-foreground block text-sm">
                                  {t("toldBy", { name: by })}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <span className="tabular-nums">{noticeText(r.notice_minutes)}</span>
                              {short ? (
                                <Badge tone="warning" className="ml-2">
                                  {t("shortBadge")}
                                </Badge>
                              ) : null}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </ShowMoreRows>
                  </Table>
                </TableScroll>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("window")}</CardTitle>
              <CardDescription>{t("windowHint")}</CardDescription>
            </CardHeader>
            <CardContent>
              {canSetWindow ? (
                <ActionForm action={saveNoticeWindow} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="windowHours">{t("window")}</Label>
                    <Select id="windowHours" name="windowHours" defaultValue={String(windowHours)}>
                      {options.map((h) => (
                        <option key={h} value={h}>
                          {t("windowOption", { hours: h })}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <SubmitButton variant="secondary">{t("saveWindow")}</SubmitButton>
                </ActionForm>
              ) : (
                <p className="font-semibold">{t("windowOption", { hours: windowHours })}</p>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {view === "hours" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("hoursTitle")}</CardTitle>
            <CardDescription>{t("hoursDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            {hours.error ? (
              <Alert tone="warning">{t("hoursFailed")}</Alert>
            ) : hoursRows.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t("hoursNone", { property: current.name })}
              </p>
            ) : (
              <TableScroll>
                <Table className="min-w-[520px]">
                  <caption className="sr-only">{t("hoursTitle")}</caption>
                  <TableHeader>
                    <tr>
                      <TableHead>{t("person")}</TableHead>
                      <TableHead>{t("weeksWorked")}</TableHead>
                      <TableHead>{t("totalHours")}</TableHead>
                      <TableHead>{t("averageHours")}</TableHead>
                    </tr>
                  </TableHeader>
                  <ShowMoreRows as="tbody" columns={4}>
                    {hoursRows.map((h) => (
                      <TableRow key={h.membership_id}>
                        <TableRowHead className="font-semibold">
                          {nameOf(h.membership_id)}
                        </TableRowHead>
                        <TableCell className="tabular-nums">{h.weeks_with_shifts} / 12</TableCell>
                        <TableCell className="tabular-nums">
                          {Number(h.total_hours).toFixed(2)}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {Number(h.average_weekly_hours).toFixed(2)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </ShowMoreRows>
                </Table>
              </TableScroll>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
