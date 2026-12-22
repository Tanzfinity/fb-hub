import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FoodSafetyTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import {
  addDays,
  formatDate,
  formatDateTime,
  londonLocalToIso,
  londonToday,
  nowMs,
} from "@/core/time";
import { MAX_RECORD_DAYS } from "@/modules/food-safety/constants";
import { PhotoLink } from "@/modules/food-safety/components/photo-link";
import {
  RetentionCard,
  type RetentionPreview,
} from "@/modules/food-safety/components/retention-card";
import { loadNamesResult, signPhotos } from "@/modules/food-safety/data";
import { daysBetween, describeLimits, formatCelsius } from "@/modules/food-safety/format";
import { PrintButton } from "@/modules/time/components/print-button";
import { fetchAll } from "@/lib/supabase/fetch-all";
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
  const t = await getTranslations("foodSafety");
  return { title: t("records.title") };
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Records for an inspection: temperatures, cleaning, deliveries, food safety
 * issues and corrective actions at one property for a date range, printable.
 * It gathers what was recorded; it does not certify anything.
 */
export default async function FoodSafetyRecordsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/food-safety/records">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "food_safety");
  if (!can(ws, "food_safety.manage")) notFound();
  const t = await getTranslations("foodSafety");
  const { current } = await getCurrentProperty(ws);
  const canOwn = can(ws, "org.manage");
  const retentionMonths = ws.organisation.food_safety_retention_months ?? null;

  const today = londonToday();
  let to = isDate(sp.to) && sp.to <= today ? sp.to : today;
  let from = isDate(sp.from) ? sp.from : addDays(to, -27);
  if (from > to) [from, to] = [to, from];
  const clipped = daysBetween(from, to) >= MAX_RECORD_DAYS;
  if (clipped) from = addDays(to, -(MAX_RECORD_DAYS - 1));
  const startIso = londonLocalToIso(`${from}T00:00`)!;
  const endIso = londonLocalToIso(`${addDays(to, 1)}T00:00`)!;

  const header = (
    <>
      <PageHeader
        eyebrow={current ? `${ws.organisation.name} · ${current.name}` : ws.organisation.name}
        title={t("records.title")}
        description={t("records.description")}
        actions={current ? <PrintButton label={t("records.print")} /> : undefined}
      />
      <div className="print:hidden">
        <FoodSafetyTabs ws={ws} />
      </div>
    </>
  );
  if (!current) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="info">{t("noProperty")}</Alert>
      </div>
    );
  }

  const supabase = await createClient();
  const org = ws.organisation.id;
  const [
    { data: equipment, error: equipmentError },
    { data: logs, error: logsError },
    { data: schedule, error: scheduleError },
    { data: deliveries, error: deliveriesError },
    { data: issues, error: issuesError },
    { data: actions, error: actionsError },
    { data: signoffPhotos, error: signoffPhotosError },
    retention,
    { data: haccp, error: haccpError },
  ] = await Promise.all([
    supabase
      .from("fs_equipment")
      .select("id, name")
      .eq("organisation_id", org)
      .eq("location_id", current.id),
    fetchAll((a, b) =>
      supabase
        .from("fs_temperature_logs")
        .select(
          "id, equipment_id, reading_c, min_c, max_c, in_range, action_taken, note, recorded_by, recorded_at, photo_path",
        )
        .eq("organisation_id", org)
        .eq("location_id", current.id)
        .gte("recorded_at", startIso)
        .lt("recorded_at", endIso)
        .order("recorded_at")
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .rpc("fs_cleaning_schedule", { p_org: org, p_from: from, p_to: to })
        .order("period_start", { ascending: false })
        .order("title")
        .order("task_id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("fs_deliveries")
        .select(
          "id, supplier_name, items, chilled_temp_c, frozen_temp_c, packaging_ok, dates_ok, outcome, issue, recorded_by, recorded_at, photo_path",
        )
        .eq("organisation_id", org)
        .eq("location_id", current.id)
        .gte("recorded_at", startIso)
        .lt("recorded_at", endIso)
        .order("recorded_at")
        .order("id")
        .range(a, b),
    ),
    ws.enabledModules.has("incidents")
      ? supabase
          .from("incident_reports")
          .select("id, title, food_category, status, reported_at, resolution_notes, resolved_at")
          .eq("organisation_id", org)
          .eq("location_id", current.id)
          .eq("kind", "food_safety")
          .gte("reported_at", startIso)
          .lt("reported_at", endIso)
          .order("reported_at")
      : Promise.resolve({ data: null, error: null }),
    fetchAll((a, b) =>
      supabase
        .from("corrective_actions")
        .select("id, source_type, title, status, resolution, created_at, resolved_at")
        .eq("organisation_id", org)
        .eq("location_id", current.id)
        .in("source_type", ["temperature", "delivery", "checklist"])
        .gte("created_at", startIso)
        .lt("created_at", endIso)
        .order("created_at")
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("fs_cleaning_signoffs")
        .select("id, photo_path")
        .eq("organisation_id", org)
        .eq("location_id", current.id)
        .gte("period_start", addDays(from, -31))
        .lte("period_start", to)
        .not("photo_path", "is", null)
        .order("id")
        .range(a, b),
    ),
    canOwn && retentionMonths
      ? supabase.rpc("fs_purge_expired", { p_org: org, p_dry_run: true })
      : Promise.resolve({ data: null }),
    supabase
      .from("fs_haccp_versions")
      .select("plan_id, version_no, published_at, review_due_on")
      .eq("organisation_id", org)
      .eq("location_id", current.id)
      .eq("status", "published")
      .maybeSingle(),
  ]);
  const signoffPhoto = new Map((signoffPhotos ?? []).map((p) => [p.id, p.photo_path]));
  const cleaning = (schedule ?? [])
    // Finished periods, plus any current weekly/monthly period already signed off.
    .filter(
      (r) =>
        r.location_id === current.id &&
        (r.period_end <= to || r.status === "done" || r.status === "late"),
    )
    .sort((a, b) => a.period_start.localeCompare(b.period_start) || a.title.localeCompare(b.title));
  const [{ names, failed: namesFailed }, photos] = await Promise.all([
    loadNamesResult(supabase, [
      ...(logs ?? []).map((l) => l.recorded_by),
      ...(deliveries ?? []).map((d) => d.recorded_by),
      ...cleaning.map((c) => c.signed_by),
    ]),
    signPhotos(supabase, [
      ...(logs ?? []).map((l) => l.photo_path),
      ...(deliveries ?? []).map((d) => d.photo_path),
      ...signoffPhoto.values(),
    ]),
  ]);
  const photoUrl = (path: string | null | undefined) => (path ? photos.get(path) : undefined);
  const nameOf = new Map((equipment ?? []).map((e) => [e.id, e.name]));
  const signedBy = (id: string | null | undefined) =>
    names.get(id ?? "") ?? (id && namesFailed ? t("notLoaded") : "");
  const failed = Boolean(
    equipmentError ||
    logsError ||
    scheduleError ||
    deliveriesError ||
    issuesError ||
    actionsError ||
    signoffPhotosError ||
    haccpError ||
    namesFailed,
  );
  const sectionFailed = <Alert tone="danger">{t("loadFailed")}</Alert>;
  const limitWords = {
    range: t("limits.range"),
    below: t("limits.below"),
    above: t("limits.above"),
  };
  const outOfRange = (logs ?? []).filter((l) => !l.in_range).length;
  const missed = cleaning.filter((c) => c.status === "missed").length;
  const rejected = (deliveries ?? []).filter((d) => d.outcome !== "accepted").length;
  const td = "align-top";

  return (
    <div className="flex flex-col gap-6 print:gap-4">
      {header}

      <form className="flex flex-wrap items-end gap-3 print:hidden" method="get">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="records-from">{t("records.from")}</Label>
          <Input id="records-from" type="date" name="from" defaultValue={from} max={today} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="records-to">{t("records.to")}</Label>
          <Input id="records-to" type="date" name="to" defaultValue={to} max={today} />
        </div>
        <Button type="submit" variant="secondary">
          {t("records.show")}
        </Button>
      </form>
      {clipped ? (
        <Alert tone="info">{t("records.clipped", { days: MAX_RECORD_DAYS })}</Alert>
      ) : null}

      <p className="text-sm font-medium">
        {t("records.period", {
          from: formatDate(from),
          to: formatDate(to),
          property: current.name,
        })}
      </p>
      <Alert tone="info">{t("records.disclaimer")}</Alert>
      {failed ? <Alert tone="danger">{t("records.loadFailed")}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("records.haccpHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {haccpError ? (
            sectionFailed
          ) : haccp ? (
            <>
              <p>
                {t("haccp.versionLine", {
                  version: haccp.version_no,
                  date: formatDate(haccp.published_at?.slice(0, 10) ?? null),
                })}
                {" · "}
                {t("haccp.reviewBy", { date: formatDate(haccp.review_due_on) })}
                {haccp.review_due_on && haccp.review_due_on < londonToday() ? (
                  <Badge tone="overdue" className="ms-2">
                    {t("haccp.overdue")}
                  </Badge>
                ) : null}
              </p>
              <Link
                href={`/app/${ws.organisation.slug}/food-safety/haccp/${haccp.plan_id}/v/${haccp.version_no}`}
                className="text-accent-text inline-flex min-h-11 items-center self-start font-bold print:hidden"
              >
                {t("records.haccpOpen")}
              </Link>
            </>
          ) : (
            <p className="text-danger font-bold">{t("records.haccpNone")}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("records.summary")}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              [
                t("records.counts.temperatures"),
                logsError ? t("notLoaded") : (logs ?? []).length,
                outOfRange ? t("records.counts.outside", { n: outOfRange }) : null,
              ],
              [
                t("records.counts.cleaning"),
                scheduleError
                  ? t("notLoaded")
                  : cleaning.filter((c) => c.status === "done" || c.status === "late").length,
                missed ? t("records.counts.missed", { n: missed }) : null,
              ],
              [
                t("records.counts.deliveries"),
                deliveriesError ? t("notLoaded") : (deliveries ?? []).length,
                rejected ? t("records.counts.issues", { n: rejected }) : null,
              ],
              [
                t("records.counts.actions"),
                actionsError ? t("notLoaded") : (actions ?? []).length,
                null,
              ],
            ].map(([label, n, extra]) => (
              <div key={String(label)} className="flex flex-col">
                <dt className="text-muted-foreground text-sm">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{n}</dd>
                {extra ? <dd className="text-danger text-sm">{extra}</dd> : null}
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <section className="flex break-inside-avoid-page flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("records.sections.temperatures")}</h2>
        {logsError ? (
          sectionFailed
        ) : (logs ?? []).length ? (
          <TableScroll>
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>{t("columns.when")}</TableHead>
                  <TableHead>{t("columns.equipment")}</TableHead>
                  <TableHead>{t("columns.reading")}</TableHead>
                  <TableHead>{t("limits.label")}</TableHead>
                  <TableHead>{t("columns.by")}</TableHead>
                  <TableHead>{t("columns.action")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {(logs ?? []).map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className={`${td} whitespace-nowrap tabular-nums`}>
                      {formatDateTime(l.recorded_at)}
                    </TableCell>
                    <TableCell className={td}>
                      {nameOf.get(l.equipment_id) ?? (equipmentError ? t("notLoaded") : "")}
                    </TableCell>
                    <TableCell className={`${td} whitespace-nowrap tabular-nums`}>
                      {formatCelsius(l.reading_c)}
                      {l.in_range ? null : (
                        <>
                          {" "}
                          <Badge tone="danger">{t("temperatures.outOfRange")}</Badge>
                        </>
                      )}
                    </TableCell>
                    <TableCell className={td}>
                      {describeLimits(l.min_c, l.max_c, limitWords)}
                    </TableCell>
                    <TableCell className={td}>{signedBy(l.recorded_by)}</TableCell>
                    <TableCell className={td}>
                      {[l.action_taken, l.note].filter(Boolean).join(" · ")}{" "}
                      <PhotoLink
                        url={photoUrl(l.photo_path)}
                        label={t("photo.view")}
                        missing={l.photo_path ? t("photo.notLoaded") : undefined}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        ) : (
          <p className="text-muted-foreground text-sm">{t("records.none")}</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("records.sections.cleaning")}</h2>
        {scheduleError ? (
          sectionFailed
        ) : cleaning.length ? (
          <TableScroll>
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>{t("columns.period")}</TableHead>
                  <TableHead>{t("columns.task")}</TableHead>
                  <TableHead>{t("columns.status")}</TableHead>
                  <TableHead>{t("columns.signedBy")}</TableHead>
                  <TableHead>{t("columns.note")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {cleaning.map((c) => (
                  <TableRow key={`${c.task_id}-${c.period_start}`}>
                    <TableCell className={`${td} whitespace-nowrap tabular-nums`}>
                      {c.frequency === "daily"
                        ? formatDate(c.period_start)
                        : `${formatDate(c.period_start)}–${formatDate(c.period_end)}`}
                    </TableCell>
                    <TableCell className={td}>
                      {[c.title, c.area].filter(Boolean).join(" · ")}
                    </TableCell>
                    <TableCell className={td}>{t(`statuses.${c.status}`)}</TableCell>
                    <TableCell className={td}>
                      {c.signed_by
                        ? `${signedBy(c.signed_by)}, ${formatDateTime(c.signed_at)}`
                        : ""}
                    </TableCell>
                    <TableCell className={td}>
                      {c.note ?? ""}{" "}
                      <PhotoLink
                        url={photoUrl(c.signoff_id ? signoffPhoto.get(c.signoff_id) : null)}
                        label={t("photo.view")}
                        missing={
                          c.signoff_id && signoffPhoto.has(c.signoff_id)
                            ? t("photo.notLoaded")
                            : undefined
                        }
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        ) : (
          <p className="text-muted-foreground text-sm">{t("records.none")}</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("records.sections.deliveries")}</h2>
        {deliveriesError ? (
          sectionFailed
        ) : (deliveries ?? []).length ? (
          <TableScroll>
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>{t("columns.when")}</TableHead>
                  <TableHead>{t("columns.supplier")}</TableHead>
                  <TableHead>{t("columns.temps")}</TableHead>
                  <TableHead>{t("columns.checks")}</TableHead>
                  <TableHead>{t("columns.outcome")}</TableHead>
                  <TableHead>{t("columns.by")}</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {(deliveries ?? []).map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className={`${td} whitespace-nowrap tabular-nums`}>
                      {formatDateTime(d.recorded_at)}
                    </TableCell>
                    <TableCell className={td}>
                      {[d.supplier_name, d.items].filter(Boolean).join(" · ")}
                    </TableCell>
                    <TableCell className={`${td} tabular-nums`}>
                      {[
                        d.chilled_temp_c !== null
                          ? t("deliveries.chilledShort", {
                              reading: formatCelsius(d.chilled_temp_c),
                            })
                          : null,
                        d.frozen_temp_c !== null
                          ? t("deliveries.frozenShort", { reading: formatCelsius(d.frozen_temp_c) })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </TableCell>
                    <TableCell className={td}>
                      {`${t("deliveries.packagingShort")}: ${d.packaging_ok ? t("deliveries.ok") : t("deliveries.notOk")}; ${t("deliveries.datesShort")}: ${d.dates_ok ? t("deliveries.ok") : t("deliveries.notOk")}`}
                    </TableCell>
                    <TableCell className={td}>
                      {t(`outcomes.${d.outcome}`)}
                      {d.issue ? ` · ${d.issue}` : ""}{" "}
                      <PhotoLink
                        url={photoUrl(d.photo_path)}
                        label={t("photo.view")}
                        missing={d.photo_path ? t("photo.notLoaded") : undefined}
                      />
                    </TableCell>
                    <TableCell className={td}>{signedBy(d.recorded_by)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        ) : (
          <p className="text-muted-foreground text-sm">{t("records.none")}</p>
        )}
      </section>

      {issues || issuesError ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("records.sections.issues")}</h2>
          {issuesError ? (
            sectionFailed
          ) : issues?.length ? (
            <ul className="divide-border flex flex-col divide-y text-sm">
              {issues.map((i) => (
                <li key={i.id} className="py-2">
                  <span className="font-medium">{i.title}</span>
                  {" · "}
                  {i.food_category ? t(`issueCategories.${i.food_category}`) : ""}
                  {" · "}
                  {formatDateTime(i.reported_at)}
                  {" · "}
                  {t(`issueStatuses.${i.status}`)}
                  {i.resolution_notes ? <span className="block">{i.resolution_notes}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("records.none")}</p>
          )}
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t("records.sections.actions")}</h2>
        {actionsError ? (
          sectionFailed
        ) : (actions ?? []).length ? (
          <ul className="divide-border flex flex-col divide-y text-sm">
            {(actions ?? []).map((a) => (
              <li key={a.id} className="py-2">
                <span className="font-medium">{a.title}</span>
                {" · "}
                {formatDateTime(a.created_at)}
                {" · "}
                {a.status === "resolved"
                  ? t("records.resolvedOn", { when: formatDateTime(a.resolved_at) })
                  : t("records.stillOpen")}
                {a.resolution ? <span className="block">{a.resolution}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">{t("records.none")}</p>
        )}
      </section>

      {canOwn ? (
        <RetentionCard
          orgSlug={ws.organisation.slug}
          months={retentionMonths}
          preview={(retention.data as RetentionPreview | null) ?? null}
        />
      ) : null}

      <p className="text-muted-foreground text-xs">
        {t("records.generated", { when: formatDateTime(new Date(nowMs()).toISOString()) })}
      </p>
    </div>
  );
}
