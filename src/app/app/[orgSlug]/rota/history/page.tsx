import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LinkTabs } from "@/components/ui/link-tabs";
import { ShowMoreRows } from "@/components/ui/show-more";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { createClient } from "@/lib/supabase/server";
import { listFormerPeople, listTeam } from "@/core/people";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, formatDateTime, isoToLondonLocal, londonToday } from "@/core/time";
import { coversWholeProperty } from "@/modules/rota/scope";
import { parseWeek, weekBounds } from "@/modules/rota/week";
import { TableScroll } from "@/components/ui/table-scroll";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-table";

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
  if (!current)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  const { startIso, endIso } = weekBounds(monday);
  const supabase = await createClient();
  const org = ws.organisation.id;
  const [team, former, history, publications, overrides] = await Promise.all([
    listTeam(ws),
    listFormerPeople(ws),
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
  const byMember = new Map([...former, ...team].map((p) => [p.membershipId, p.name]));
  const byUser = new Map([...former, ...team].map((p) => [p.userId, p.name]));
  const who = (m: string | null | undefined) =>
    m ? (byMember.get(m) ?? tr("someone")) : tr("openShift");
  const when = (v: Version) =>
    v?.starts_at && v.ends_at
      ? `${formatDate(isoToLondonLocal(v.starts_at).slice(0, 10)).slice(0, 5)} ${isoToLondonLocal(v.starts_at).slice(11, 16)}–${isoToLondonLocal(v.ends_at).slice(11, 16)}`
      : "";
  const describe = (v: Version) =>
    [who(v?.membership_id), when(v), v?.role_label].filter(Boolean).join(" · ");
  const ruleName = (r: string) => (t.has(`rules.${r}` as never) ? t(`rules.${r}` as never) : r);
  const TABS = ["edits", "publications", "overrides"] as const;
  const tab = TABS.find((k) => k === sp.tab) ?? "edits";
  const link = (week: string, k: string = tab) => `${base}/history?week=${week}&tab=${k}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      <LinkTabs
        label={t("title")}
        tabs={TABS.map((k) => ({ href: link(monday, k), label: t(k), active: k === tab }))}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="icon">
          <Link href={link(addDays(monday, -7))} aria-label={tr("previousWeek")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <p className="font-semibold">
          {tr("weekOf", { start: formatDate(monday), end: formatDate(addDays(monday, 6)) })}
        </p>
        <Button asChild variant="secondary" size="icon">
          <Link href={link(addDays(monday, 7))} aria-label={tr("nextWeek")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
        <Link
          href={`${base}?week=${monday}`}
          className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline sm:ml-auto"
        >
          {t("back")}
        </Link>
      </div>
      {coversWholeProperty(ws, current.id) ? null : <Alert tone="info">{td("history")}</Alert>}

      {tab === "edits" ? (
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
                  <ShowMoreRows as="tbody" columns={5}>
                    {(history.data ?? []).map((h) => (
                      <TableRow key={h.id} className="align-top">
                        <TableCell className="whitespace-nowrap">
                          {formatDateTime(h.changed_at)}
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "font-semibold",
                              h.action === "cancelled" && "text-(--danger-text)",
                            )}
                          >
                            {t(`actions.${h.action}` as never)}
                          </span>
                          {h.was_published ? (
                            <span className="text-muted-foreground block text-sm">
                              {h.announced_at ? t("announced") : t("notAnnounced")}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>{describe(h.before as Version)}</TableCell>
                        <TableCell>{describe(h.after as Version)}</TableCell>
                        <TableCell>{byUser.get(h.changed_by ?? "") ?? tr("someone")}</TableCell>
                      </TableRow>
                    ))}
                  </ShowMoreRows>
                </Table>
              </TableScroll>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "publications" ? (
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
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {(publications.data ?? []).map((p) => {
                  const snap = (Array.isArray(p.snapshot) ? p.snapshot : []) as Version[];
                  return (
                    <li key={p.id} className="py-3 first:pt-0">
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
                      <details>
                        <summary className="text-accent-text inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold hover:underline">
                          {t("snapshot")}
                        </summary>
                        <ul className="flex flex-col gap-0.5 text-sm">
                          {snap.map((v, i) => (
                            <li key={i}>{describe(v)}</li>
                          ))}
                        </ul>
                      </details>
                    </li>
                  );
                })}
              </ShowMoreRows>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "overrides" ? (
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
              <ShowMoreRows as="ul" className="divide-border flex flex-col divide-y">
                {(overrides.data ?? []).map((o) => (
                  <li key={o.id} className="py-3 first:pt-0">
                    <p className="font-semibold">
                      {ruleName(o.rule)} · {o.membership_id ? who(o.membership_id) : t("staffing")}
                      {o.shift_date ? ` · ${formatDate(o.shift_date)}` : ""}
                    </p>
                    <p>“{o.reason}”</p>
                    <p className="text-muted-foreground text-sm">
                      {byUser.get(o.overridden_by ?? "") ?? tr("someone")} ·{" "}
                      {formatDateTime(o.overridden_at)} · {t(`context.${o.context}` as never)}
                    </p>
                  </li>
                ))}
              </ShowMoreRows>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
