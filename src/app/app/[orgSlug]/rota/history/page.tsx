import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  addDays,
  formatDate,
  formatDateTime,
  formatLongDate,
  isoToLondonLocal,
  londonToday,
} from "@/core/time";
import { coversWholeProperty } from "@/modules/rota/scope";
import { parseWeek, weekBounds } from "@/modules/rota/week";
import { TableScroll } from "@/components/ui/table-scroll";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("rota.history");
  return { title: t("title") };
}

type Version = {
  membership_id?: string | null;
  starts_at?: string;
  ends_at?: string;
  role_label?: string | null;
} | null;

/**
 * A week's edit history (every add, change, removal, restore and revert, with
 * who and when) and its read-only publication snapshots. Managers only.
 */
export default async function RotaHistoryPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/history">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "rota.manage")) notFound();
  const t = await getTranslations("rota.history");
  const tr = await getTranslations("rota");
  const td = await getTranslations("rota.departmentLimits");
  const { current } = await getCurrentProperty(ws);
  const base = `/app/${ws.organisation.slug}/rota`;
  const monday = parseWeek(sp.week, londonToday());
  if (!current) return <Alert tone="info">{tr("noProperty")}</Alert>;
  const { startIso, endIso } = weekBounds(monday);
  const supabase = await createClient();
  const org = ws.organisation.id;
  const [team, history, publications, overrides] = await Promise.all([
    listTeam(ws),
    supabase
      .from("shift_history")
      .select(
        "id, shift_id, action, before, after, membership_id, shift_starts_at, was_published, changed_by, changed_at, announced_at",
      )
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .gte("shift_starts_at", startIso)
      .lt("shift_starts_at", endIso)
      .order("changed_at", { ascending: false })
      .limit(300),
    // Complete for people who plan the whole property; otherwise their departments' shifts only.
    supabase.rpc("rota_publication_versions", {
      p_org: org,
      p_location: current.id,
      p_week: monday,
    }),
    supabase
      .from("rota_overrides")
      .select(
        "id, rule, detail, reason, context, membership_id, shift_date, overridden_by, overridden_at",
      )
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .gte("shift_date", monday)
      .lte("shift_date", addDays(monday, 6))
      .order("overridden_at", { ascending: false }),
  ]);
  const byMember = new Map(team.map((p) => [p.membershipId, p.name]));
  const byUser = new Map(team.map((p) => [p.userId, p.name]));
  const who = (m: string | null | undefined) =>
    m ? (byMember.get(m) ?? tr("someone")) : tr("openShift");
  const when = (v: Version) =>
    v?.starts_at && v.ends_at
      ? `${formatDate(isoToLondonLocal(v.starts_at).slice(0, 10)).slice(0, 5)} ${isoToLondonLocal(v.starts_at).slice(11, 16)}–${isoToLondonLocal(v.ends_at).slice(11, 16)}`
      : "";
  const describe = (v: Version) =>
    [who(v?.membership_id), when(v), v?.role_label].filter(Boolean).join(" · ");
  const ruleName = (r: string) => (t.has(`rules.${r}` as never) ? t(`rules.${r}` as never) : r);
  const link = (week: string) => `${base}/history?week=${week}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker={`${formatLongDate(new Date())} · ${current.name}`}
        title={t("title")}
        description={t("description")}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="sm">
          <Link href={link(addDays(monday, -7))} aria-label={tr("previousWeek")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <p className="font-semibold">
          {tr("weekOf", { start: formatDate(monday), end: formatDate(addDays(monday, 6)) })}
        </p>
        <Button asChild variant="secondary" size="sm">
          <Link href={link(addDays(monday, 7))} aria-label={tr("nextWeek")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
        <Link
          href={`${base}?week=${monday}`}
          className="text-primary text-sm font-semibold hover:underline sm:ml-auto"
        >
          {t("back")}
        </Link>
      </div>
      {coversWholeProperty(ws, current.id) ? null : <Alert tone="info">{td("history")}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle>{t("publications")}</CardTitle>
          <CardDescription>{t("publicationsHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {publications.error ? (
            <Alert tone="danger">{td("loadError")}</Alert>
          ) : (publications.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noPublications")}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {(publications.data ?? []).map((p) => {
                const snap = (Array.isArray(p.snapshot) ? p.snapshot : []) as Version[];
                return (
                  <li key={p.id} className="border-border rounded-md border p-3 text-sm">
                    <p className="font-semibold">
                      {formatDateTime(p.published_at)} ·{" "}
                      {byUser.get(p.published_by ?? "") ?? tr("someone")}
                    </p>
                    <p className="text-muted-foreground">
                      {p.whole_property
                        ? t("publicationCounts", {
                            added: p.new_count ?? 0,
                            changed: p.changed_count ?? 0,
                            removed: p.cancelled_count ?? 0,
                            total: snap.length,
                          })
                        : td("publishedShifts", { count: snap.length })}
                    </p>
                    <details className="mt-1">
                      <summary className="text-primary cursor-pointer text-xs font-semibold">
                        {t("snapshot")}
                      </summary>
                      <ul className="mt-2 flex flex-col gap-0.5 text-xs">
                        {snap.map((v, i) => (
                          <li key={i}>{describe(v)}</li>
                        ))}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("edits")}</CardTitle>
          <CardDescription>{t("editsHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {history.error ? (
            <Alert tone="danger">{td("loadError")}</Alert>
          ) : (history.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noEdits")}</p>
          ) : (
            <TableScroll>
              <Table className="min-w-[640px]">
                <caption className="sr-only">{t("edits")}</caption>
                <TableHeader>
                  <tr>
                    <TableHead>{t("when")}</TableHead>
                    <TableHead>{t("what")}</TableHead>
                    <TableHead>{t("before")}</TableHead>
                    <TableHead>{t("after")}</TableHead>
                    <TableHead>{t("by")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {(history.data ?? []).map((h) => (
                    <TableRow key={h.id} className="align-top">
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(h.changed_at)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          tone={
                            h.action === "cancelled"
                              ? "danger"
                              : h.action === "created"
                                ? "success"
                                : "neutral"
                          }
                        >
                          {t(`actions.${h.action}` as never)}
                        </Badge>
                        {h.was_published ? (
                          <span className="text-muted-foreground block text-xs">
                            {h.announced_at ? t("announced") : t("notAnnounced")}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>{describe(h.before as Version)}</TableCell>
                      <TableCell>{describe(h.after as Version)}</TableCell>
                      <TableCell>{byUser.get(h.changed_by ?? "") ?? tr("someone")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("overrides")}</CardTitle>
          <CardDescription>{t("overridesHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {overrides.error ? (
            <Alert tone="danger">{td("loadError")}</Alert>
          ) : (overrides.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noOverrides")}</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {(overrides.data ?? []).map((o) => (
                <li key={o.id} className="border-border rounded-md border p-2">
                  <p className="font-semibold">
                    {ruleName(o.rule)} · {o.membership_id ? who(o.membership_id) : t("staffing")}
                    {o.shift_date ? ` · ${formatDate(o.shift_date)}` : ""}
                  </p>
                  <p>“{o.reason}”</p>
                  <p className="text-muted-foreground text-xs">
                    {byUser.get(o.overridden_by) ?? tr("someone")} ·{" "}
                    {formatDateTime(o.overridden_at)} · {t(`context.${o.context}` as never)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
