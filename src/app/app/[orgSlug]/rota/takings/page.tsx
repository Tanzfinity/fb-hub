import { propertyLimits } from "@/core/property-limits";
import { DepartmentLimitPage } from "@/components/department-limit";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form-controls";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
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
import { createClient } from "@/lib/supabase/server";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { addDays, formatDate, londonToday } from "@/core/time";
import { formatPence } from "@/core/money";
import { parseWeek } from "@/modules/rota/week";
import { saveTakings } from "@/modules/rota/takings-actions";
import { byDay, sourceLabel, streamsToShow, type SalesDay } from "@/modules/rota/takings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("takings");
  return { title: t("title") };
}

const pounds = (pence: number | null | undefined) =>
  pence === null || pence === undefined ? "" : (pence / 100).toFixed(2);

/**
 * A week's takings at a property. Connected tills and hotel systems fill it in; a
 * manager types figures only where nothing is connected. Each figure says where it
 * came from. Needs takings.manage.
 */
export default async function TakingsPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/rota/takings">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "rota");
  if (!can(ws, "takings.manage")) notFound();
  const t = await getTranslations("takings");
  const tr = await getTranslations("rota");
  const tw = await getTranslations("rota.weekdays");
  const tp = await getTranslations("integrationSettings.providers");
  const { current } = await getCurrentProperty(ws);
  if (!current)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} />
        <Alert tone="info">{tr("noProperty")}</Alert>
      </div>
    );
  const limits = await propertyLimits(ws);
  if (!limits.covers("whole_property", current.id))
    return (
      <DepartmentLimitPage
        back={{ href: `/app/${ws.organisation.slug}/rota`, label: tr("title") }}
        title={t("title")}
        area="takings"
        failed={limits.failed}
      />
    );
  const today = londonToday();
  const monday = parseWeek(sp.week, today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const earliest = addDays(today, -731);
  const base = `/app/${ws.organisation.slug}/rota`;
  const supabase = await createClient();
  const [{ data, error }, notes] = await Promise.all([
    supabase.rpc("sales_daily", { p_org: ws.organisation.id, p_from: monday, p_to: days[6] }),
    // Notes on typed figures (sales_daily() returns figures only).
    supabase
      .from("sales_records")
      .select("day, stream, note")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", current.id)
      .eq("source", "manual")
      .gte("day", monday)
      .lte("day", days[6]),
  ]);
  const noteFor = new Map((notes.data ?? []).map((n) => [`${n.day}_${n.stream}`, n.note]));
  const failed = Boolean(error || notes.error);
  const rows = (data ?? []) as SalesDay[];
  const map = byDay(rows, current.id);
  const streams = streamsToShow(rows, current.id);
  const mine = rows.filter((r) => r.location_id === current.id);
  const total = mine.reduce((sum, r) => sum + r.net_pence, 0);
  const covered = mine.filter((r) => r.covers !== null);
  const covers = covered.reduce((sum, r) => sum + (r.covers ?? 0), 0);
  const coveredNet = covered.reduce((sum, r) => sum + r.net_pence, 0);
  const anySystem = mine.some((r) => sourceLabel(r.sources).kind !== "typed");
  const dayName = (d: string) =>
    `${tw(String(((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1))} ${formatDate(d)}`;
  // One table holds every stream, so a box says which stream it is for when there are several.
  const forDay = (d: string, stream: (typeof streams)[number]) =>
    streams.length === 1 ? dayName(d) : `${dayName(d)}, ${t(`streams.${stream}`)}`;
  const link = (w: string) => `${base}/takings?week=${w}`;
  const providerName = (key: string) => (tp.has(key) ? tp(key) : key);

  const sourceBadge = (row: SalesDay | undefined) => {
    if (!row) return <span className="text-muted-foreground">{t("notYet")}</span>;
    const s = sourceLabel(row.sources);
    if (s.kind === "typed") return <Badge tone="neutral">{t("typed")}</Badge>;
    if (s.kind === "practice") return <Badge tone="info">{t("practice")}</Badge>;
    return (
      <Badge tone="success">
        {t("fromSystem", { names: s.providers.map(providerName).join(", ") })}
      </Badge>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        back={{ href: `${base}?week=${monday}`, label: tr("backToRota") }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="secondary" size="icon">
          <Link href={link(addDays(monday, -7))} aria-label={tr("previousWeek")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <p className="font-semibold">
          {tr("weekOf", { start: formatDate(monday), end: formatDate(days[6]) })}
        </p>
        <Button asChild variant="secondary" size="icon">
          <Link href={link(addDays(monday, 7))} aria-label={tr("nextWeek")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      </div>

      {failed ? <Alert tone="warning">{t("loadFailed")}</Alert> : null}

      {!failed ? (
        <p>
          {t("weekTotal")}: <strong className="tabular-nums">{formatPence(total)}</strong> ·{" "}
          {t("weekCovers")}:{" "}
          <strong className="tabular-nums">{covered.length ? covers : "–"}</strong> ·{" "}
          {t("perCover")}:{" "}
          <strong className="tabular-nums">
            {covers > 0 ? formatPence(Math.round(coveredNet / covers)) : "–"}
          </strong>
        </p>
      ) : null}

      {!failed ? (
        <ActionForm action={saveTakings}>
          <input type="hidden" name="orgSlug" value={ws.organisation.slug} />
          <input type="hidden" name="locationId" value={current.id} />
          <input type="hidden" name="week" value={monday} />
          <Card>
            <CardHeader>
              <CardTitle>
                {streams.length === 1 ? t(`streams.${streams[0]}`) : t("title")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <TableScroll>
                <Table className="min-w-[640px]">
                  <caption className="sr-only">{t("title")}</caption>
                  <TableHeader>
                    <tr>
                      <TableHead>{t("day")}</TableHead>
                      <TableHead>{t("net")}</TableHead>
                      <TableHead>{t("covers")}</TableHead>
                      <TableHead>{t("note")}</TableHead>
                      <TableHead>{t("source")}</TableHead>
                    </tr>
                  </TableHeader>
                  {streams.map((stream) => (
                    <TableBody key={stream}>
                      {streams.length > 1 ? (
                        <TableRow>
                          <TableRowHead colSpan={5} scope="rowgroup" className="pt-5 font-bold">
                            {t(`streams.${stream}`)}
                          </TableRowHead>
                        </TableRow>
                      ) : null}
                      {days.map((d) => {
                        const row = map.get(d)?.get(stream);
                        const system = row && sourceLabel(row.sources).kind !== "typed";
                        const editable = !system && d <= today && d >= earliest;
                        const key = `${d}_${stream}`;
                        return (
                          <TableRow key={d}>
                            <TableRowHead className="font-semibold whitespace-nowrap">
                              {dayName(d)}
                            </TableRowHead>
                            {editable ? (
                              <>
                                <TableCell>
                                  {row ? (
                                    <input type="hidden" name={`had_${key}`} value="1" />
                                  ) : null}
                                  <Input
                                    name={`net_${key}`}
                                    inputMode="decimal"
                                    aria-label={t("netFor", { day: forDay(d, stream) })}
                                    defaultValue={pounds(row?.net_pence)}
                                    className="w-28"
                                  />
                                </TableCell>
                                <TableCell>
                                  <Input
                                    name={`covers_${key}`}
                                    type="number"
                                    min="0"
                                    max="100000"
                                    aria-label={t("coversFor", { day: forDay(d, stream) })}
                                    defaultValue={row?.covers ?? ""}
                                    className="w-24"
                                  />
                                </TableCell>
                                <TableCell>
                                  <Input
                                    name={`note_${key}`}
                                    maxLength={200}
                                    aria-label={t("noteFor", { day: forDay(d, stream) })}
                                    defaultValue={noteFor.get(key) ?? ""}
                                  />
                                </TableCell>
                              </>
                            ) : (
                              <>
                                <TableCell className="tabular-nums">
                                  {row ? formatPence(row.net_pence) : "–"}
                                </TableCell>
                                <TableCell className="tabular-nums">{row?.covers ?? "–"}</TableCell>
                                <TableCell className="text-muted-foreground text-sm">
                                  {row?.typed_ignored ? t("typedIgnored") : null}
                                </TableCell>
                              </>
                            )}
                            <TableCell>{d > today && !row ? "–" : sourceBadge(row)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  ))}
                </Table>
              </TableScroll>
            </CardContent>
          </Card>
          <p className="text-muted-foreground text-sm">{t("noSystemHint")}</p>
          <SubmitButton className="self-start">{t("save")}</SubmitButton>
        </ActionForm>
      ) : null}

      {!anySystem ? (
        <p className="text-muted-foreground">
          {t("connectHint")}{" "}
          {can(ws, "integrations.manage") ? (
            <Link
              href={`/app/${ws.organisation.slug}/settings/integrations`}
              className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
            >
              {t("connectLink")}
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
