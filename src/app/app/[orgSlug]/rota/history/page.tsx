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
import { addDays, formatDate, formatDateTime, isoToLondonLocal, londonToday } from "@/core/time";
import { parseWeek, weekBounds } from "@/modules/rota/week";
import { TableScroll } from "@/components/ui/table-scroll";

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
    supabase
      .from("rota_publications")
      .select("id, published_at, published_by, new_count, changed_count, cancelled_count, snapshot")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .eq("week_start", monday)
      .order("published_at", { ascending: false }),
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
        eyebrow={`${ws.organisation.name} · ${current.name}`}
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

      <Card>
        <CardHeader>
          <CardTitle>{t("publications")}</CardTitle>
          <CardDescription>{t("publicationsHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {(publications.data ?? []).length === 0 ? (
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
                      {t("publicationCounts", {
                        added: p.new_count,
                        changed: p.changed_count,
                        removed: p.cancelled_count,
                        total: snap.length,
                      })}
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
          {(history.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("noEdits")}</p>
          ) : (
            <TableScroll>
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">{t("edits")}</caption>
                <thead>
                  <tr className="border-border border-b text-left">
                    <th scope="col" className="p-2">
                      {t("when")}
                    </th>
                    <th scope="col" className="p-2">
                      {t("what")}
                    </th>
                    <th scope="col" className="p-2">
                      {t("before")}
                    </th>
                    <th scope="col" className="p-2">
                      {t("after")}
                    </th>
                    <th scope="col" className="p-2">
                      {t("by")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(history.data ?? []).map((h) => (
                    <tr key={h.id} className="border-border border-b align-top">
                      <td className="p-2 whitespace-nowrap">{formatDateTime(h.changed_at)}</td>
                      <td className="p-2">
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
                      </td>
                      <td className="p-2">{describe(h.before as Version)}</td>
                      <td className="p-2">{describe(h.after as Version)}</td>
                      <td className="p-2">{byUser.get(h.changed_by ?? "") ?? tr("someone")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
          {(overrides.data ?? []).length === 0 ? (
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
